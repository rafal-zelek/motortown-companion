-- Run against the unpacked ZIP. UE4SS callbacks and loader entry points are
-- represented by test doubles so these tests also run on non-Windows builders.
local root, flavor, temp = arg[1], arg[2], arg[3]
local mods = root .. "/Win64/ue4ss/Mods/"
local scripts = mods .. "ProductionExport/Scripts/"
local originalOpen = io.open
local function write(name, value)
    local f = assert(originalOpen(temp .. "/" .. name, "w"))
    f:write(value)
    f:close()
end
io.open = function(path, mode)
    local name = path:match("^Z:/runtime/production%-[^/]+/([^/]+)$")
    return originalOpen(name and (temp .. "/" .. name) or path, mode)
end
local selected, samples = {}, {}
package.loadlib = function(path, symbol)
    assert(symbol == "mt_production_sample")
    table.insert(selected, path)
    return function() table.insert(samples, path) end
end
local sampler = dofile(scripts .. "NativeProduction.lua")
local shipped = "Z:/runtime/server/MotorTown/Binaries/Win64/ue4ss/Mods/ProductionExport/native/production.dll"
local id = string.rep("a",64)
sampler()
assert(samples[1] == shipped)
write("active", id)
sampler()
if flavor == "prod" then
    assert(#selected == 1 and samples[2] == shipped)
else
    assert(#selected == 2 and samples[2] == "Z:/runtime/production-native/" .. id .. ".dll")
    sampler()
    assert(#selected == 2 and samples[3] == samples[2])
    os.remove(temp .. "/active")
    sampler()
    assert(samples[4] == shipped)
end

local token = string.rep("a",32)
write("reload-request", token)
local restarted = 0
RestartMod = function(name)
    assert(name == "ProductionExport")
    restarted = restarted + 1
end
local watcher
LoopAsync = function(_, callback) watcher = callback end
if flavor == "dev" then
    dofile(mods .. "ProductionExportReload/Scripts/main.lua")
    watcher()
    assert(restarted == 0)
    token = string.rep("b",32)
    write("reload-request", token)
    watcher()
    watcher()
    assert(restarted == 1)
end
package.path = scripts .. "?.lua;" .. package.path
RegisterHook = function() end
LoopInGameThreadWithDelay = function() end
dofile(scripts .. "main.lua")
local ack = originalOpen(temp .. "/reload-loaded", "r")
if flavor == "dev" then
    assert(ack and ack:read("*a") == token)
    ack:close()
else
    assert(not ack)
end
