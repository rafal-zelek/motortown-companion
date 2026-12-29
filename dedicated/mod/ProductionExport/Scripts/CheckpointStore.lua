-- Two complete generations per character and world. A new generation is written
-- to a temporary file, then takes the place of the older slot. On Windows rename
-- cannot replace an existing target, so the older slot is removed first; the
-- newer slot stays readable throughout. The footer is accepted last on read.
--
-- Returns rows, save, problem. When saved data exists but cannot be understood
-- (another format version, or no readable generation left) rows is nil and
-- nothing may be written: those files can still hold the player's fleet.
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
    -- ENOENT is the only failure to open which means that nothing was saved.
    local function read(slot)
        local file, _, code = io.open(prefix .. slot, "rb")
        if not file then return code == 2 and "absent" or "unreadable" end
        local data = file:read("*a")
        file:close()
        if not data then return "unreadable" end
        local version = data:match("^v(%d+)\t")
        if version and version ~= "2" then return "unsupported" end
        local seq, rows = parse(data)
        return seq and "good" or "unreadable", seq, rows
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
    local left, leftSeq, a = read(0)
    local right, rightSeq, b = read(1)
    if left == "unsupported" or right == "unsupported" then
        return nil, nil, "saved by an unsupported format version; files left untouched: " .. prefix .. "*"
    end
    local good = left == "good" or right == "good"
    if not good and (left == "unreadable" or right == "unreadable") then
        return nil, nil, "no readable generation; files left untouched: " .. prefix .. "*"
    end
    local seq, rows = leftSeq or 0, a or {}
    if rightSeq and rightSeq > seq then seq, rows = rightSeq, b end
    local problem
    if left == "unreadable" or right == "unreadable" then
        problem = "one unreadable generation; using generation " .. seq
    end
    local saved = contents(serialize(rows))
    -- Returns true only when a new generation reached the disk.
    local function save(nextRows)
        local lines = serialize(nextRows)
        local current = contents(lines)
        if current == saved then return false end
        local nextSeq = seq + 1
        local slot = prefix .. nextSeq%2
        local file = assert(io.open(slot .. ".tmp", "wb"))
        table.insert(lines, 1, "v2\t" .. nextSeq)
        lines[#lines+1] = "end\t" .. nextSeq .. "\t" .. #nextRows
        local written, err = file:write(table.concat(lines,"\n"),"\n")
        local closed, closeErr = file:close()
        assert(written,err)
        assert(closed,closeErr)
        os.remove(slot)
        assert(os.rename(slot .. ".tmp", slot))
        seq, saved = nextSeq, current
        return true
    end
    return rows, save, problem
end
return create
