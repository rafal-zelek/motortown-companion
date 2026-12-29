-- Best-effort log and telemetry output. Nothing here raises when the data
-- directory is missing or unwritable.
local _, root = require("Context")()
local path = root .. "/production-probe.log"
local limit = 512 * 1024
local Log = {}
local unwritable = false

local function console(text)
    pcall(print, "[ProductionExport] " .. text .. "\n")
end

local function append(message)
    local f = assert(io.open(path, "a"))
    if f:seek("end") >= limit then
        f:close()
        os.remove(path .. ".previous")
        -- Stay bounded even if the old file cannot be kept.
        if not os.rename(path, path .. ".previous") then os.remove(path) end
        f = assert(io.open(path, "a"))
    end
    local written, err = f:write(os.time(), " ", message, "\n")
    f:close()
    assert(written, err)
end

-- Every call tries the file again; the failure itself is announced once.
function Log.note(message)
    message = tostring(message)
    local ok, err = pcall(append, message)
    if not ok then
        if not unwritable then console("cannot write the log, using the console: " .. tostring(err)) end
        console(message)
    end
    unwritable = not ok
end

local reported = {}
-- Run fn; report an identical failure only once until it succeeds again.
function Log.guarded(key, fn, ...)
    local ok, err = pcall(fn, ...)
    err = not ok and tostring(err) or nil
    if err and err ~= reported[key] then Log.note(key .. ": " .. err) end
    reported[key] = err
    return ok
end

local failing = {}
-- A telemetry write. One line while any export fails, however many files do;
-- the next tick is the retry.
function Log.export(name, fn)
    local ok, err = pcall(fn)
    if not ok and not next(failing) then
        Log.note("telemetry export failing, will keep retrying: " .. tostring(err))
    end
    failing[name] = not ok or nil
end

function Log.write(file, mode, ...)
    local f = assert(io.open(file, mode))
    local written, err = f:write(...)
    local closed, closeErr = f:close()
    assert(written, err)
    assert(closed, closeErr)
end

return Log
