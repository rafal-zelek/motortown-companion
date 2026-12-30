-- Two complete generations per character and world. A new generation is written
-- to a temporary file, then takes the place of the older slot. On Windows rename
-- cannot replace an existing target, so the older slot is removed first; the
-- newer slot stays readable throughout. The footer is accepted last on read.
--
-- A third file, "slow", is a copy refreshed every ten minutes. Lua cannot fsync,
-- so a host crash can empty both recent slots at once. The slow copy is read only
-- when neither slot is usable, however new it is.
--
-- Returns rows, save, problem, refresh, unavailable.
-- * Saved data exists but cannot be understood (another format version, or no
--   readable generation left): rows is nil and nothing may be written, because
--   those files can still hold the player's fleet.
-- * No file is visible and the directory cannot be written either: rows is nil and
--   unavailable is true. That says nothing about the player; ask again later.
local slowInterval, settle, verifyInterval = 600, 60, 60
local function create(base, world, owner)
    local prefix = base .. "fleet-" .. world .. "-" .. owner .. "-"
    local function parse(data)
        local seq, body, footer, count = data:match("^v2\t(%d+)\n(.-)end\t(%d+)\t(%d+)\n$")
        if not seq or seq ~= footer then return end
        local rows = {}
        for line in body:gmatch("([^\n]+)\n") do
            local fields = {}
            for value in (line .. "\t"):gmatch("(.-)\t") do fields[#fields+1] = value end
            if (#fields ~= 14 and #fields ~= 15) or (fields[1] ~= "worker" and fields[1] ~= "personal")
                or not fields[2]:match("^%d+$") then return end
            rows[#rows+1] = fields
        end
        if #rows ~= tonumber(count) then return end
        return tonumber(seq), rows
    end
    -- ENOENT is the only failure to open which can mean that nothing was saved.
    -- Any other code, including one this runtime does not map, is "unreadable".
    local function read(name)
        local file, _, code = io.open(prefix .. name, "rb")
        if not file then return {status = code == 2 and "absent" or "unreadable"} end
        local data = file:read("*a")
        file:close()
        if not data then return {status = "unreadable"} end
        local version = data:match("^v(%d+)\t")
        if version and version ~= "2" then return {status = "unsupported"} end
        local seq, rows = parse(data)
        return {status = seq and "good" or "corrupt", seq = seq, rows = rows, data = data}
    end
    -- What the disk holds now: best (a file), absent, or blocked (a reason).
    local function inspect()
        local a, b = read("0"), read("1")
        local function either(status) return a.status == status or b.status == status end
        if either("unsupported") then
            return {blocked = "saved by an unsupported format version; files left untouched: " .. prefix .. "*"}
        end
        if either("good") then
            local best = a.status == "good" and a or b
            if b.status == "good" and b.seq > best.seq then best = b end
            return {best = best, damaged = either("corrupt") or either("unreadable")}
        end
        local slow = read("slow")
        if slow.status == "unsupported" then
            return {blocked = "saved by an unsupported format version; files left untouched: " .. prefix .. "*"}
        end
        -- A slot that cannot even be read may be intact and newer than the copy.
        if slow.status == "good" and not either("unreadable") then return {best = slow, slow = true} end
        if a.status == "absent" and b.status == "absent" and slow.status == "absent" then return {absent = true} end
        return {blocked = "no readable generation; files left untouched: " .. prefix .. "*",
            unopened = either("unreadable") or slow.status == "unreadable"}
    end
    -- A missing directory and a missing file fail to open alike. Only a directory
    -- which accepts a file proves that the fleet files are really not there.
    local function writable()
        local marker = io.open(base .. "write-test", "w")
        if not marker then return false end
        marker:close()
        os.remove(base .. "write-test")
        return true
    end
    local function serialize(rows)
        local lines = {}
        for i,fields in ipairs(rows) do lines[i] = table.concat(fields,"\t") end
        return lines
    end
    -- The game may enumerate the same vehicles in a different order.
    local function contents(lines)
        local sorted = table.move(lines,1,#lines,1,{})
        table.sort(sorted)
        return table.concat(sorted,"\n")
    end
    local function put(name, data)
        local file = assert(io.open(prefix .. name .. ".tmp", "wb"))
        local written, err = file:write(data)
        local closed, closeErr = file:close()
        assert(written,err)
        assert(closed,closeErr)
    end
    local function promote(name)
        os.remove(prefix .. name)
        assert(os.rename(prefix .. name .. ".tmp", prefix .. name))
    end

    local disk = inspect()
    if not disk.best and (disk.absent or disk.unopened) and not writable() then
        return nil, nil, "the data directory is missing or not writable", nil, true
    end
    if disk.blocked then return nil, nil, disk.blocked end
    local problem
    if disk.slow then
        problem = "no usable recent generation; using the slow copy, generation " .. disk.best.seq
    elseif disk.damaged then
        problem = "one unreadable generation; using generation " .. disk.best.seq
    end
    -- mine and previous are the exact generations this session loaded or wrote.
    -- saved is nil when the recent slots must be rewritten even if nothing changed.
    local seq, saved, mine, previous, slowKnown = 0, contents({}), nil, nil, nil
    local function adopt(found)
        seq, previous = found.best.seq, nil
        if found.slow then saved, mine, slowKnown = nil, nil, found.best.data
        else saved, mine = contents(serialize(found.best.rows)), found.best.data end
    end
    if disk.best then adopt(disk) end
    local rows = disk.best and disk.best.rows or {}
    local slow = disk.slow and disk.best or read("slow")
    slowKnown = slow.data
    local slowLocked = slow.status == "unsupported"
    if slowLocked then
        problem = (problem and problem .. "; " or "") .. "the slow copy has an unsupported format version and is left untouched"
    end
    local checked = os.time()
    local slowDue, staged = checked, nil
    if slow.status == "good" and contents(serialize(slow.rows)) == saved then slowDue = checked + slowInterval end

    -- Compare the disk with this session. Returns foreign rows if the disk holds a
    -- generation this session neither loaded nor wrote; it then becomes the base.
    local function verify()
        local found = inspect()
        if found.blocked then error(found.blocked, 0) end
        if found.absent then saved = nil
        elseif found.slow and found.best.data == slowKnown then saved = nil
        elseif found.best.data == mine then
        elseif found.best.data == previous then
            -- The latest slot was lost. Continue beside the one which survived.
            seq, mine, saved = found.best.seq, previous, nil
        else
            adopt(found)
            return found.best.rows
        end
        checked = os.time()
    end
    -- Returns true only when a new generation reached the disk. Returns false and
    -- the rows found when the files changed under this session: a directory mounted
    -- or restored late. Nothing is written then; merge the rows and save again.
    local function save(nextRows)
        local lines = serialize(nextRows)
        local current = contents(lines)
        local now = os.time()
        if current == saved and now >= checked and now - checked < verifyInterval then return false end
        local found = verify()
        if found then return false, found end
        if current == saved then return false end
        local nextSeq = seq + 1
        table.insert(lines, 1, "v2\t" .. nextSeq)
        lines[#lines+1] = "end\t" .. nextSeq .. "\t" .. #nextRows
        local data = table.concat(lines,"\n") .. "\n"
        put(nextSeq%2, data)
        promote(nextSeq%2)
        seq, saved, previous, mine = nextSeq, current, mine, data
        return true
    end
    -- Refresh the slow copy; call it after save. The temporary file rests for a
    -- minute before it replaces the old copy, so that the operating system has
    -- written it out and one crash cannot empty the copy and both slots together.
    local function refresh()
        local now = os.time()
        if slowLocked or not mine then return false end
        if staged then
            if now < staged.at then staged.at = now end
            if now - staged.at < settle then return false end
            local ready = staged
            staged = nil
            local target = read("slow")
            if target.status == "unsupported" then
                slowLocked = true
                error("the slow copy has an unsupported format version and is left untouched", 0)
            end
            -- Another directory may be mounted here by now: let save look first.
            local found = inspect()
            if not found.best or (found.best.data ~= mine and found.best.data ~= previous)
                or read("slow.tmp").data ~= ready.data then
                checked, slowDue = now - verifyInterval, now + settle
                return false
            end
            slowDue = now + settle
            promote("slow")
            slowKnown, slowDue = ready.data, now + slowInterval
            return true
        end
        if now < slowDue - slowInterval then slowDue = now + slowInterval end
        if now < slowDue then return false end
        if slowKnown == mine then slowDue = now + slowInterval;return false end
        slowDue = now + settle
        put("slow", mine)
        staged = {at = now, data = mine}
        return false
    end
    return rows, save, problem, refresh
end
return create
