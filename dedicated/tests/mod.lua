-- Every staged mod through its main.lua as the Federation host runs it: own globals,
-- only its own files, own data directory. Each alone, all together, then settings,
-- unwritable data and log bounds.
-- arg: folder with the staged mods, fresh temporary directory.
local stage, temp = assert(arg[1]), assert(arg[2]) .. "/"
local open, say = io.open, print
local function eq(a, b, why) if a ~= b then error((why or "") .. ": " .. tostring(a) .. " ~= " .. tostring(b), 2) end end

local now, denied = 100000, nil
os.time = function() return now end
io.open = function(p, m)
    if denied and p:find(denied) then return nil, p .. ": Permission denied", 13 end
    return open(p, m)
end
local console = {}
print = function(text) console[#console+1] = text end
local function count(list, text) local n = 0; for _, m in ipairs(list) do if m:find(text, 1, true) then n = n + 1 end end; return n end

-- A world in which every mod has work: a stuck, damaged AI truck of an online
-- player's company, and that player's own trailer.
local obj = function(v) v.IsValid = function() return true end; return v end
local str = function(v) return {ToString = function() return v end} end
local G = function(n) return {A = n, B = 0, C = 0, D = 0} end
local origin = {X = 0, Y = 0, Z = 0}
local address = 0
local function actor(v)
    address = address + 1
    local mine = address
    v.GetAddress = function() return mine end
    v.GetVelocity = function() return origin end
    v.K2_GetActorLocation = function() return origin end
    v.K2_GetActorRotation = function() return {Pitch = 0, Yaw = 0, Roll = 0} end
    return obj(v)
end
local function vehicle(id, class, companyId)
    local name = obj({GetFName = function() return str(class) end})
    return actor({Net_VehicleId = id, Net_OwnerCompanyGuid = G(companyId), Net_Seats = {}, CargoSpaces = {},
        Net_OwnerCharacterId = {CharacterGuid = G(7), UniqueNetId = str("steam7")},
        IsA = function() return true end, GetClass = function() return name end})
end
local requests = 0
local ps = actor({CharacterGuid = G(7), OwnCompanyGuid = G(8), VehicleKey = str("None"), Character = actor({}),
    GetPlayerName = function() return str("Player") end})
local pc = actor({PlayerState = ps, ServerMaintenanceCompanyVehicle = function() requests = requests + 1 end})
ps.GetPlayerController = function() return pc end
local truck, trailer = vehicle(1, "Truck_C", 8), vehicle(2, "CaravanTrailer_C", 0)
truck.NetLC_VehicleState = {Condition = 0.05}
truck.Controller = obj({IsA = function() return true end})
local company = {OwnerPC = pc, OwnerCharacterId = truck.Net_OwnerCharacterId, Guid = G(8), MoneyTransactions = {},
    Settings = {Name = str("Haul\u{2028}age\u{85}Co")}, BusRoutes = {},
    TruckRoutes = {{Guid = G(9), RouteName = str("Coal"), DeliveryPoints = {}}},
    Vehicles = {{VehicleId = 1, VehicleActor = truck, VehicleKey = str("Truck"), DailyStats = {}, VehicleState = 2,
        RoutePointIndex = 1, DestinationLocation = origin, Setting = {RouteGuid = G(9)}}}}
local map = function(values) return {ForEach = function(_, fn)
    for k, v in pairs(values) do fn({get = function() return str(k) end}, {get = function() return v end}) end
end} end
local site = obj({DeliveryPointGuid = G(6), DeliveryPointFlags = 8,
    ProductionConfigs = {{ProductionTimeSeconds = 60, ProductionSpeedMultiplier = 1, InputCargos = map({Coal = 2}), InputCargoTypes = map({}),
        OutputCargos = map({Steel = 1}), OutputCargoTypes = map({})}},
    Net_ProductionStatuses = {{Progress = 0.5, ProductionSpeedMultiplier = 1, ProductionFlags = 0}}})
local state = obj({Net_WorldGuid = G(5), PlayerArray = {ps}, Vehicles = {truck, trailer},
    Net_CompanySystem = obj({Server_Companies = {company}}),
    Net_DeliverySystem = obj({DeliveryPoints = {site}, Deliveries = {}})})
local broken
function FindFirstOf() if broken then error(broken) end return state end
function StaticFindObject()
    return obj({GetWorldOriginLocation = function() return origin end, GetWorldDeltaSeconds = function() return 0.02 end})
end

-- The part of the host which matters here. Like mtpm, it makes only the data
-- directory itself. A module of another mod cannot be found.
local case, timers, hooks, hookError
local function data(id) return temp .. case .. "/" .. id .. "/" end
local function directory(id) assert(os.execute("mkdir -p '" .. data(id) .. "'")) end
local function read(id, name) local f = open(data(id) .. name, "rb"); if not f then return end; local d = f:read("a"); f:close(); return d end
local function begin(name) case, timers, hooks, requests, console = name, {}, {}, 0, {} end
local function load(id, config, bare)
    local env, loaded = setmetatable({}, {__index = _G}), {}
    env._G = env
    if not bare then env.mtmod_context = {features = {}, config = config or {}, data_root = data(id):sub(1, -2)} end
    env.LoopInGameThreadWithDelay = function(_, fn) timers[#timers+1] = fn end
    env.RegisterHook = function(name, fn) if hookError then error(hookError) end; hooks[name] = fn end
    env.require = function(name)
        if loaded[name] == nil then loaded[name] = assert(loadfile(stage .. "/" .. id .. "/Scripts/" .. name .. ".lua", "t", env))() end
        return loaded[name]
    end
    return pcall(assert(loadfile(stage .. "/" .. id .. "/Scripts/main.lua", "t", env)))
end
local function start(id, config) directory(id); assert(load(id, config)) end
local function tick(n)
    for _ = 1, n or 1 do
        now = now + 3
        for _, fn in ipairs(timers) do fn() end
    end
end

local FEED, REPAIR, RESUME, STUCK = "rafal.market-feed", "rafal.fleet-repair", "rafal.fleet-resume", "rafal.stuck-log"
local reward = "/Script/MotorTown.MotorTownPlayerController:ClientGiveReward"
local logout = "/Script/MotorTown.MTCompanySystem:OnPlayerStateRemoved"
local fleet = "fleet-" .. string.format("%08X", 5) .. string.rep("0", 24) .. "-" .. string.format("%08X", 7) .. string.rep("0", 24)
local mods = {
    [FEED] = {config = {}, hook = reward, files = {"cargo-rewards.tsv", "drivers-0.tsv", "drivers-1.tsv", "market-feed.log",
        "production-0.tsv", "production-1.tsv", "shipping-0.tsv", "shipping-1.tsv"}},
    [REPAIR] = {config = {threshold = 0.1}, files = {"fleet-repair.log"}},
    [RESUME] = {config = {checkpoint_interval = 5}, hook = logout, files = {fleet .. "-1", fleet .. "-slow", "fleet-resume.log"}},
    [STUCK] = {config = {interval_seconds = 3, window_seconds = 45, radius_m = 3}, files = {"stuck-events.tsv", "stuck-log.log"}},
}
local function run(...)
    for _, id in ipairs({...}) do start(id, mods[id].config) end
    tick(3)
    if hooks[reward] then
        hooks[reward](nil, {get = function() return {TransactionType = 1, RewardEntries = {{bShowMoney = true, Money = 9}}} end})
    end
    tick(20)
    local expected = {}
    for _, id in ipairs({...}) do
        assert(os.execute("LC_ALL=C ls -A '" .. data(id) .. "' > '" .. temp .. "listing'"))
        local names, listing = {}, open(temp .. "listing")
        for name in listing:lines() do names[#names+1] = name end
        listing:close()
        eq(table.concat(names, " "), table.concat(mods[id].files, " "), case .. ", files of " .. id)
        if mods[id].hook then expected[mods[id].hook] = true end
    end
    for name in pairs(hooks) do assert(expected[name], case .. ": unexpected hook " .. name) end
    for name in pairs(expected) do assert(hooks[name], case .. ": missing hook " .. name) end
    eq(#console, 0, case .. ": console output " .. tostring(console[1]))
end
-- Alone: a mod does its own work and nothing of the others.
for id in pairs(mods) do
    begin("alone-" .. id)
    run(id)
    eq(requests, id == REPAIR and 1 or 0, "repair requests of " .. id)
end
begin("together"); run(FEED, REPAIR, RESUME, STUCK)
eq(requests, 1, "one request per low-condition episode")
assert(read(FEED, "production-0.tsv"):find("\t1\t60\tCoal=2\t\tSteel=1\t\t1\n", 1, true))
assert(read(FEED, "shipping-0.tsv"):find("\tHaul age Co\n", 1, true), "line separators in a company name")
assert(read(FEED, "drivers-0.tsv"):find("AI · Haul age Co", 1, true), "line separators in a driver name")
assert(read(FEED, "cargo-rewards.tsv"):match("\t9\n$"))
assert(read(STUCK, "stuck-events.tsv"):find("\nstuck\t", 1, true))
assert(read(RESUME, fleet .. "-1"):find("\npersonal\t2\t", 1, true))
for id in pairs(mods) do
    eq(select(2, read(id, id:match("%.(.+)") .. ".log"):gsub(" start\n", "")), 1, "own log of " .. id)
end
-- No host context: main raises before anything is registered.
begin("bare")
for id in pairs(mods) do
    local started, why = load(id, nil, true)
    assert(not started and why:find("mtmod_context", 1, true)); eq(#timers, 0); eq(next(hooks), nil)
end

-- Repair threshold: the float32 boundary is inclusive, above it nothing is requested.
begin("threshold")
truck.NetLC_VehicleState.Condition = 0.15
start(REPAIR, {threshold = 0.1}); tick(2); eq(requests, 0, "above the threshold")
begin("threshold"); start(REPAIR, {threshold = 0.2}); tick(2); eq(requests, 1, "configured threshold")
truck.NetLC_VehicleState.Condition = 0.3; tick(1)
truck.NetLC_VehicleState.Condition = string.unpack("f", string.pack("f", 0.2)); tick(2)
eq(requests, 2, "float32 boundary of a new episode")
truck.NetLC_VehicleState.Condition = 0.05
-- A vehicle with a human in the driver's seat is left alone.
ps.Character.Net_Seat = obj({SeatType = 1, GetOwner = function() return truck end})
begin("driven"); start(REPAIR, mods[REPAIR].config); tick(3); eq(requests, 0, "repaired under a human driver")
ps.Character.Net_Seat = nil

-- An unusable setting leaves the mod inactive and says why in its own log.
begin("settings")
for id, config in pairs({[REPAIR] = {threshold = 2}, [RESUME] = {checkpoint_interval = 4},
    [STUCK] = {interval_seconds = 60, window_seconds = 45, radius_m = 3}}) do
    directory(id)
    local started, why = load(id, config)
    assert(not started and why:find("must be", 1, true), id .. " accepted its settings"); eq(#timers, 0); eq(next(hooks), nil)
    assert(read(id, id:match("%.(.+)") .. ".log"):find("not started: ", 1, true), id)
end

-- Export failure: one line, and exports resume once writable.
begin("failing"); denied = "%.tsv$"
start(FEED); tick(6)
eq(select(2, read(FEED, "market-feed.log"):gsub("export failing", "")), 1, "export failure repeated")
denied = nil; tick(1); assert(read(FEED, "production-1.tsv") and read(FEED, "drivers-1.tsv"), "export not retried")
-- A failing production sample does not skip shipping.
begin("sampler")
local points = state.Net_DeliverySystem.DeliveryPoints
state.Net_DeliverySystem.DeliveryPoints = {{IsValid = function() error("bad site") end}}
start(FEED); tick(3); assert(read(FEED, "shipping-1.tsv")); eq(read(FEED, "production-1.tsv"), nil)
state.Net_DeliverySystem.DeliveryPoints = points
-- A hook the game refuses is logged at load and does not stop anything.
begin("hook"); hookError = "no such function"
start(FEED); tick(3); assert(read(FEED, "production-1.tsv"))
eq(select(2, read(FEED, "market-feed.log"):gsub("no such function", "")), 1, "refused hook")
hookError = nil

-- Missing data directory: the mods start, work, say so once and recover.
begin("missing")
assert(load(FEED)); assert(load(REPAIR, mods[REPAIR].config)); assert(hooks[reward]); tick(5)
eq(requests, 1, "repair without a data directory")
eq(count(console, "[market-feed] cannot write the log"), 1); eq(count(console, "[fleet-repair] cannot write the log"), 1)
eq(count(console, "export failing"), 1)
assert(#console < 12, "console spam: " .. #console)
directory(FEED); tick(1); assert(read(FEED, "production-0.tsv") or read(FEED, "production-1.tsv"))

-- Identical errors are written once; the log is bounded with one previous file.
begin("log"); start(FEED); broken = "boom"; tick(50)
eq(select(2, read(FEED, "market-feed.log"):gsub("boom", "")), 2, "one line for each of the two loops")
for i = 1, 3000 do broken = string.rep("x", 500) .. i; tick(1) end
broken = nil
assert(#read(FEED, "market-feed.log") <= 513 * 1024, "log not bounded")
assert(#read(FEED, "market-feed.log.previous") <= 513 * 1024, "previous log not bounded")
eq(read(FEED, "market-feed.log.previous.previous"), nil)

say("mods alone and together, settings, unwritable data and log bounds passed")
