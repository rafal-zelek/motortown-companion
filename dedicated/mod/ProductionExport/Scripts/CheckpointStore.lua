-- Two complete generations per character and world. On Windows rename cannot
-- replace an existing target. Write the older slot and accept its footer last.
local function create(base, world, owner)
    local prefix = base .. "fleet-" .. world .. "-" .. owner .. "-"
    local function read(slot)
        local file = io.open(prefix .. slot, "rb")
        if not file then return end
        local data = file:read("*a")
        file:close()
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
    local left, a = read(0)
    local right, b = read(1)
    local seq, rows = left or 0, a or {}
    if right and right > seq then seq, rows = right, b end
    local function save(nextRows)
        local nextSeq = seq + 1
        local file = assert(io.open(prefix .. nextSeq%2, "wb"))
        local lines = {"v2\t" .. nextSeq}
        for _,fields in ipairs(nextRows) do lines[#lines+1] = table.concat(fields,"\t") end
        lines[#lines+1] = "end\t" .. nextSeq .. "\t" .. #nextRows
        local written, err = file:write(table.concat(lines,"\n"),"\n")
        local closed, closeErr = file:close()
        assert(written,err)
        assert(closed,closeErr)
        seq = nextSeq
    end
    return rows, save
end
return create
