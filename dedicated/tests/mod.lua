-- Drive the built Federation payload through main.lua: settings, isolation of
-- auto-repair from telemetry, unwritable data directory and log bounds.
-- arg: payload directory, fresh temporary directory.
package.path = assert(arg[1]) .. "/Scripts/?.lua;" .. package.path
local temp = assert(arg[2]) .. "/"
local open, say = io.open, print
local function eq(a, b, why) if a ~= b then error((why or "") .. ": " .. tostring(a) .. " ~= " .. tostring(b), 2) end end

local toml = assert(open("../creator-release.toml", "r")):read("a")
assert(toml:find('\ntelemetry = { type = "boolean", default = true }', 1, true), "telemetry must default to on")

-- data is the data directory of the current case, with a trailing slash.
local data, denied = temp .. "data/", nil
io.open = function(p, m)
    if denied and p:find(denied) then return nil, p .. ": Permission denied", 13 end
    return open(p, m)
end
os.getenv = function() return "1" end
local console = {}
print = function(text) console[#console+1] = text end
local function count(list, text) local n = 0; for _, m in ipairs(list) do if m:find(text, 1, true) then n = n + 1 end end; return n end
local function read(name) local f = open(data .. name, "rb"); if not f then return end; local d = f:read("a"); f:close(); return d end
local function export(name) return read(name) end
local function exported()
    for _, name in ipairs({"drivers-0", "drivers-1", "production-0", "production-1", "shipping-0", "shipping-1"}) do
        if export(name .. ".tsv") then return name end
    end
    if export("cargo-rewards.tsv") then return "cargo-rewards" end
end
-- Like mtpm: only the data directory itself exists, nothing below it.
local function directory(name)
    assert(os.execute("mkdir -p '" .. temp .. name .. "'"))
    return temp .. name .. "/"
end

-- Minimal world: one owned company with one AI-driven vehicle.
local obj = function(v) v.IsValid = function() return true end; return v end
local str = function(v) return {ToString = function() return v end} end
local owner = {A=1,B=2,C=3,D=4}
local requests = 0
local pc = obj({PlayerState = obj({CharacterGuid = owner}),
    ServerMaintenanceCompanyVehicle = function() requests = requests + 1 end})
local origin = {X=0,Y=0,Z=0}
local truck = obj({NetLC_VehicleState = {Condition = 0.05}, CargoSpaces = {},
    Controller = obj({IsA = function() return true end}), IsA = function() return true end,
    GetAddress = function() return 5 end, GetVelocity = function() return origin end,
    K2_GetActorLocation = function() return origin end, K2_GetActorRotation = function() return {Yaw=0} end})
local company = {OwnerPC = pc, OwnerCharacterId = {CharacterGuid = owner}, Guid = owner, MoneyTransactions = {},
    Settings = {Name = str("Haul\u{2028}age\u{85}Co")},
    Vehicles = {{VehicleId = 1, VehicleActor = truck, VehicleKey = str("Truck"), DailyStats = {}}}}
local state = obj({PlayerArray = {}, Vehicles = {}, Net_CompanySystem = obj({Server_Companies = {company}}),
    Net_DeliverySystem = obj({DeliveryPoints = {}, Deliveries = {}})})
local broken
function FindFirstOf() if broken then error(broken) end return state end
function StaticFindObject() return {GetWorldOriginLocation = function() return origin end} end

local timers, hooks, hookError
LoopInGameThreadWithDelay = function(_, fn) timers[#timers+1] = fn end
RegisterHook = function(name, fn) if hookError then error(hookError) end; hooks[name] = fn end
local function boot(features, threshold)
    for _, name in ipairs({"Context", "Log", "World", "Telemetry", "Drivers", "AutoRepair", "Checkpoint"}) do
        package.loaded[name] = nil
    end
    timers, hooks, requests, console = {}, {}, 0, {}
    mtmod_context = features and {features = features, data_root = data:sub(1, -2),
        config = {auto_repair = {threshold = threshold or 0.1}, resume = {checkpoint_interval = 5}}}
    dofile(arg[1] .. "/Scripts/main.lua")
end
local function tick(n)
    for _ = 1, n or 1 do for _, fn in ipairs(timers) do fn() end end
end
local function on(telemetry, repair) return {telemetry = telemetry, auto_repair = repair, resume = false} end

-- No host context: main raises before anything is registered.
data = directory("nocontext")
local started, why = pcall(boot, nil)
assert(not started and why:find("mtmod_context", 1, true)); eq(#timers, 0); eq(next(hooks), nil)
boot({}) -- every feature off (the environment enables nothing)
tick(3); eq(requests, 0); eq(exported(), nil)

-- Everything on.
data = directory("all")
boot(on(true, true)); tick(3)
eq(requests, 1, "one request per low-condition episode")
assert(export("production-0.tsv") or export("production-1.tsv"))
local shipping = export("shipping-0.tsv") or export("shipping-1.tsv")
assert(shipping:find("\tHaul age Co\n", 1, true), "line separators in a company name")
assert((export("drivers-0.tsv") or export("drivers-1.tsv")):find("AI · Haul age Co", 1, true), "line separators in a driver name")
assert(hooks["/Script/MotorTown.MotorTownPlayerController:ClientGiveReward"])
hooks["/Script/MotorTown.MotorTownPlayerController:ClientGiveReward"](nil,
    {get = function() return {TransactionType = 1, RewardEntries = {{bShowMoney = true, Money = 9}}} end})
assert(export("cargo-rewards.tsv"):match("\t9\n$"))

-- Telemetry off: repair still happens, no export exists.
data = directory("off")
boot(on(false, true)); tick(3)
eq(requests, 1, "repair with telemetry off"); eq(exported(), nil); eq(next(hooks), nil)

-- Threshold: the float32 boundary is inclusive, above it nothing is requested.
data = directory("threshold")
truck.NetLC_VehicleState.Condition = 0.15
boot(on(false, true), 0.1); tick(2); eq(requests, 0, "above the threshold")
boot(on(false, true), 0.2); tick(2); eq(requests, 1, "configured threshold")
truck.NetLC_VehicleState.Condition = 0.3; tick(1)
truck.NetLC_VehicleState.Condition = string.unpack("f", string.pack("f", 0.2)); tick(2)
eq(requests, 2, "float32 boundary of a new episode")
truck.NetLC_VehicleState.Condition = 0.05
-- A vehicle with a human in the driver's seat is left alone.
local seat = obj({SeatType = 1, GetOwner = function() return truck end})
state.PlayerArray = {obj({Character = obj({Net_Seat = seat})})}
boot(on(false, true)); tick(3); eq(requests, 0, "repaired under a human driver")
state.PlayerArray = {}
-- An unusable threshold disables only auto-repair.
boot(on(true, true), 2); tick(2); eq(requests, 0); assert(exported())
assert(export("production-probe.log"):find("auto-repair not started", 1, true))

-- Export failure: repair continues, one line, export resumes once writable.
data, denied = directory("failing"), "%.tsv$"
boot(on(true, true)); tick(1); eq(requests, 1, "export failure stopped repair")
truck.NetLC_VehicleState.Condition = 0.5; tick(1); truck.NetLC_VehicleState.Condition = 0.05; tick(5)
eq(requests, 2)
local _, lines = export("production-probe.log"):gsub("telemetry export failing", "")
eq(lines, 1, "export failure repeated")
denied = nil; tick(1); assert(exported(), "export not retried")

-- A failing production sample does not skip shipping.
data = directory("sampler")
local points = state.Net_DeliverySystem.DeliveryPoints
state.Net_DeliverySystem.DeliveryPoints = {{IsValid = function() error("bad site") end}}
boot(on(true, false)); tick(3)
assert(export("shipping-0.tsv") or export("shipping-1.tsv")); eq(export("production-1.tsv"), nil)
state.Net_DeliverySystem.DeliveryPoints = points

-- Missing data directory: the mod starts, works, says so once and recovers.
data = temp .. "missing/"
boot(on(true, true)); assert(hooks["/Script/MotorTown.MotorTownPlayerController:ClientGiveReward"]); tick(5)
eq(requests, 1, "repair without a data directory")
eq(count(console, "cannot write the log"), 1); eq(count(console, "telemetry export failing"), 1)
assert(#console < 8, "console spam: " .. #console)
directory("missing"); tick(1)
assert(exported() and export("production-probe.log") == nil or export("production-probe.log"))

-- A hook the game refuses is logged at load and does not stop anything.
data, hookError = directory("hook"), "no such function"
boot(on(true, true)); tick(3); eq(requests, 1); assert(exported())
local _, refusals = export("production-probe.log"):gsub("no such function", "")
eq(refusals, 1, "refused hook")
hookError = nil

-- Identical errors are written once; the log is bounded with one previous file.
data = directory("log")
boot(on(true, true)); broken = "boom"; tick(50)
local _, repeats = export("production-probe.log"):gsub("boom", "")
eq(repeats, 3, "one line for each of the three loops") -- telemetry, drivers, auto-repair
for i = 1, 3000 do broken = string.rep("x", 500) .. i; tick(1) end
broken = nil
assert(#export("production-probe.log") <= 513 * 1024, "log not bounded")
assert(#export("production-probe.log.previous") <= 513 * 1024, "previous log not bounded")
eq(export("production-probe.log.previous.previous"), nil)

say("mod settings, auto-repair isolation, unwritable data and log bounds passed")
