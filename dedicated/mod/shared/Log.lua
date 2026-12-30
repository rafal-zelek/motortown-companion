-- The mod's own log, <name>.log in its data directory. Writing it never raises, also
-- when that directory is missing or unwritable.
local _, root = require("Context")()
local name, path -- set by Log.start
local limit = 512 * 1024
local Log = {}
local unwritable = false

local function console(text)
    pcall(print, "[" .. name .. "] " .. text .. "\n")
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

-- Start the mod. A failure is also written to the mod's own log, then raised, so
-- that the host reports the mod as inactive.
function Log.start(mod, fn)
    name, path = mod, root .. "/" .. mod .. ".log"
    Log.note("start")
    local ok, err = pcall(fn)
    if not ok then
        Log.note("not started: " .. tostring(err))
        error(err, 0)
    end
end

return Log
