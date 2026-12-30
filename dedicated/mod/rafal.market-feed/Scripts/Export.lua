-- Best-effort writes of the exported files.
local log = require("Log")
local failing = {}
local Export = {}
-- Run a write. One line while any export fails, however many files do;
-- the next tick is the retry.
function Export.attempt(name, fn)
    local ok, err = pcall(fn)
    if not ok and not next(failing) then
        log.note("export failing, will keep retrying: " .. tostring(err))
    end
    failing[name] = not ok or nil
end

-- Replace a whole file.
function Export.file(name, path, ...)
    local parts = {...}
    Export.attempt(name, function()
        local f = assert(io.open(path, "w"))
        local written, err = f:write(table.unpack(parts))
        local closed, closeErr = f:close()
        assert(written, err)
        assert(closed, closeErr)
    end)
end

return Export
