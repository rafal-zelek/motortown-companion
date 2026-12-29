-- Real Lua and native dynamic loader. Supply UE4SS scheduling and restart
-- callbacks so the test can advance the isolated server by one tick on demand.
local root = assert(os.getenv("MT_TEST_RUNTIME"))
local scripts = root .. "/server/MotorTown/Binaries/Win64/ue4ss/Mods/ProductionExport/Scripts/"
local function mapped(p) return (p:gsub("^Z:/runtime/", root .. "/")) end
local open = io.open
io.open = function(path, mode) return open(mapped(path), mode) end
local loadlib = package.loadlib
package.loadlib = function(path, symbol) return loadlib(mapped(path), symbol) end
local watcher, sampler
LoopAsync = function(_, callback) watcher = callback end
LoopInGameThreadWithDelay = function() end
RegisterHook = function() end
package.path = scripts .. "?.lua;" .. package.path
function RestartMod()
    for _, name in ipairs({"Drivers", "NativeProduction", "Checkpoint", "CheckpointStore"}) do package.loaded[name] = nil end
    dofile(scripts .. "main.lua")
    sampler = require("NativeProduction")
end
RestartMod()
dofile(root .. "/server/MotorTown/Binaries/Win64/ue4ss/Mods/ProductionExportReload/Scripts/main.lua")
io.stdout:setvbuf("no")
for _ in io.lines() do
    local ok, err = pcall(watcher)
    if not ok then io.stderr:write(tostring(err), "\n") end
    sampler()
    print("tick")
end
