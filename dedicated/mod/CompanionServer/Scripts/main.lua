-- Without the host context this raises, and the host reports the mod as inactive.
local context = require("Context")()
local log = require("Log")
log.note("start")
local function start(feature, fn)
    local started, err = pcall(fn)
    if not started then log.note(feature .. " not started: " .. tostring(err)) end
end
if context.features.telemetry == true then
    start("telemetry", function() require("Telemetry").start() end)
    start("driver telemetry", function() require("Drivers")() end)
end
if context.features.auto_repair == true then
    start("auto-repair", function() require("AutoRepair").start() end)
end
if context.features.stuck_log == true then
    start("stuck log", function() require("StuckLog").start() end)
end
if context.features.resume == true then
    start("resume", function() require("Checkpoint").start(log.note) end)
end
