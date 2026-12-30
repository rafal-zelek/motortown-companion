-- The stuck log, driven through main.lua: events, recovery, trailers, unreadable
-- properties, bounds, and that it only reads.
-- arg: payload directory, fresh temporary directory.
package.path = assert(arg[1]) .. "/Scripts/?.lua;" .. package.path
local temp = assert(arg[2]) .. "/"
local open, say = io.open, print
local function eq(a, b, why) if a ~= b then error((why or "") .. ": " .. tostring(a) .. " ~= " .. tostring(b), 2) end end
print = function() end

local toml = assert(open("../creator-release.toml", "r")):read("a")
assert(toml:find('\nstuck_log = { type = "boolean", default = false }', 1, true), "the stuck log must default to off")

local now, data = 100000, nil
os.time = function() return now end
local function read(name) local f = open(data .. name, "rb"); if not f then return end; local d = f:read("a"); f:close(); return d end
local function directory(name)
    assert(os.execute("mkdir -p '" .. temp .. name .. "'"))
    data = temp .. name .. "/"
end

-- Every write to a game object fails the test, and so does a call the double lacks.
-- A property it lacks reads as an invalid object, as in UE4SS.
local nothing = setmetatable({}, {__index = {IsValid = function() return false end}})
local function obj(fields)
    fields.IsValid = fields.IsValid or function() return true end
    return setmetatable({}, {__index = function(_, k) local v = fields[k]; if v == nil then return nothing end; return v end,
        __newindex = function(_, k) error("the stuck log wrote " .. k) end}), fields
end
local str = function(v) return {ToString = function() return v end} end
local G = function(n) return {A = n, B = 0, C = 0, D = 0} end
local address = 0
local function vehicle(id, class, at, yaw)
    address = address + 1
    local mine, name = address, obj({GetFName = function() return str(class) end})
    local v = {x = at or 0, y = 0, yaw = yaw or 0, Net_VehicleId = id}
    v.GetAddress = function() return mine end
    v.GetClass = function() return name end
    v.IsA = function() return true end
    v.K2_GetActorLocation = function() return {X = v.x, Y = v.y, Z = 7} end
    v.K2_GetActorRotation = function() return {Pitch = 0, Yaw = v.yaw, Roll = 0} end
    v.GetVelocity = function() return {X = 1000, Y = 0, Z = 0} end
    v.Controller = obj({IsA = function(_, c) return c == "/Script/MotorTown.MTVehicleAIController" end})
    return obj(v)
end

local world, finds, truck, entry, company
local function scene()
    local actor
    actor, truck = vehicle(21, "Titan_C")
    truck.Throttle, truck.Brake, truck.Steer = 1, 0.25, -0.5
    truck.GetVehicleLOD = function() return 2 end
    truck.Net_MovementOwnerPC = obj({})
    entry = {VehicleId = 21, VehicleActor = actor, VehicleState = 2, RoutePointIndex = 4, Setting = {RouteGuid = G(9)},
        DestinationLocation = {X = 0, Y = 30000, Z = 7}}
    company = {Guid = G(8), Vehicles = {entry}, BusRoutes = {{Guid = G(5), RouteName = str("Line 5")}},
        TruckRoutes = {{Guid = G(3), RouteName = str("Other")}, {Guid = G(9), RouteName = str("Coal\tto\nHarbor")}}}
    local driven = vehicle(50, "Car_C", 12000)
    local seat = obj({SeatType = 1, GetOwner = function() return driven end})
    world = {PlayerArray = {obj({Character = obj({Net_Seat = seat})})}, Vehicles = {actor},
        Net_CompanySystem = obj({Server_Companies = {company}})}
    finds = 0
    local state = obj(world)
    function FindFirstOf() finds = finds + 1; return state end
end
function StaticFindObject()
    return obj({GetWorldOriginLocation = function() return {X = 0, Y = 0, Z = 0} end,
        GetWorldDeltaSeconds = function() return 0.02 end})
end
RegisterHook = function(name) error("hook " .. name) end

local timers, delays
LoopInGameThreadWithDelay = function(ms, fn) timers[#timers+1] = fn; delays[#delays+1] = ms end
local function boot(on, config)
    for _, name in ipairs({"Context", "Log", "World", "StuckLog"}) do package.loaded[name] = nil end
    timers, delays = {}, {}
    mtmod_context = {features = {telemetry = false, auto_repair = false, resume = false, stuck_log = on}, data_root = data:sub(1, -2),
        config = {stuck_log = config or {interval_seconds = 3, window_seconds = 45, radius_m = 3}}}
    dofile(arg[1] .. "/Scripts/main.lua")
end
local function tick(n, each)
    for _ = 1, n or 1 do
        now = now + 3
        if each then each() end
        for _, fn in ipairs(timers) do fn() end
    end
end
-- Rows of the file as tables by column name, heartbeats left out.
local function rows(record)
    local names, found = nil, {}
    for line in (read("stuck-events.tsv") or ""):gmatch("([^\n]*)\n") do
        local fields = {}
        for value in (line .. "\t"):gmatch("(.-)\t") do fields[#fields+1] = value end
        if not names then names = fields else
            eq(#fields, #names, "columns")
            local row = {}
            for i, name in ipairs(names) do row[name] = fields[i] end
            if record and row.record == record or not record and row.record ~= "heartbeat" then found[#found+1] = row end
        end
    end
    return found
end
local function case(name) directory(name); scene(); boot(true) end

-- Off: no timer and no file.
directory("off"); scene(); boot(false); tick(30)
eq(#timers, 0); eq(finds, 0); eq(read("stuck-events.tsv"), nil)

-- A moving truck gives a heartbeat and no event; the game state is searched once.
case("moving"); eq(#timers, 1); eq(delays[1], 3000)
tick(100, function() truck.x = truck.x + 50 end)
eq(#rows(), 0, "event while moving"); eq(finds, 1, "object searches")
eq(#rows("heartbeat"), 1); eq(rows("heartbeat")[1].trucks, "1"); eq(rows("heartbeat")[1].stuck, "0")
tick(101, function() truck.x = truck.x + 50 end); eq(#rows("heartbeat"), 2, "one heartbeat in ten minutes")

-- One event when the window has passed, with the state and the path.
case("event"); truck.x = -900
tick(1); truck.x = -600; tick(5); truck.x = 0
tick(15); eq(#rows(), 0, "event before the window")
tick(1); eq(#rows(), 1, "event after the window")
local e = rows()[1]
eq(e.record, "stuck"); eq(e.vehicle, "ai:00000008000000000000000000000000:21"); eq(e.class, "Titan_C")
eq(e.x, "0"); eq(e.z, "7"); eq(e.speed_kmh, "36.0"); eq(e.throttle, "1.00"); eq(e.brake, "0.25"); eq(e.steer, "-0.50")
eq(e.state, "2"); eq(e.route, "Coal to Harbor"); eq(e.route_point, "4"); eq(e.destination_m, "300"); eq(e.lod, "2")
eq(e.movement_owner, "1"); eq(e.player_m, "120"); eq(e.trailers, ""); eq(e.frame_ms, "20.0")
eq(e.path, "-45:0,0,7;-30:0,0,7;-15:0,0,7")
-- Rocking within the radius is the same event, not another one.
tick(400, function() truck.x = truck.x == 0 and 200 or 0 end)
eq(#rows(), 1, "duplicate event"); eq(rows("heartbeat")[3].stuck, "1")
truck.x = 500; tick(1)
local r = rows()[2]
eq(r.record, "recovered"); eq(r.event, e.event); eq(r.reason, "moved"); eq(r.moved_m, "5.0"); eq(r.duration_s, "1203")
-- It can get stuck again, under a new id, and disappear.
tick(16); eq(#rows(), 3); assert(rows()[3].event ~= e.event, "event id reused")
company.Vehicles = {}; tick(2)
eq(#rows(), 4); eq(rows()[4].reason, "gone"); eq(rows()[4].event, rows()[3].event)
eq(select(2, read("stuck-events.tsv"):gsub("record\ttime", "")), 1, "one header")

-- Slow progress inside every window's end points is still progress.
case("loop"); tick(60, function() truck.x = (now // 3 % 10) * 100 end); eq(#rows(), 0, "driving in circles")
-- A player at the wheel, a truck without an AI, a bus and a truck without a route.
case("player"); world.PlayerArray = {obj({Character = obj({Net_Seat = obj({SeatType = 1, GetOwner = function() return entry.VehicleActor end})})})}
tick(30); eq(#rows(), 0, "player-driven"); eq(rows("heartbeat")[1].trucks, "0")
case("parked"); truck.Controller = nothing; tick(30); eq(#rows(), 0, "parked")
case("bus"); entry.Setting.RouteGuid = G(5); tick(30); eq(#rows(), 0, "bus")
case("idle"); entry.Setting.RouteGuid = G(0); tick(30); eq(#rows(), 0, "no route"); eq(rows("heartbeat")[1].no_route, "1")
entry.Setting.RouteGuid = G(9); tick(14); eq(#rows(), 0, "time without a route counted"); tick(1); eq(#rows(), 1)
-- A server which stood still for a minute did not watch the truck.
case("gap"); tick(5); now = now + 60; tick(15); eq(#rows(), 0, "gap counted"); tick(1); eq(#rows(), 1)

-- Trailers: a chain, each angle to the vehicle in front and across 180 degrees.
case("trailers"); truck.yaw = 170
local first, f = vehicle(31, "Lead,A_C", -800, -150); f.Net_Tractor = entry.VehicleActor
local second, s = vehicle(32, "Rear_C", -1600, 165); s.Net_Tractor = first
local other, o = vehicle(33, "Other_C", 0, 0); o.Net_Tractor = vehicle(99, "Else_C")
world.Vehicles = {entry.VehicleActor, second, other, first}
tick(16)
eq(rows()[1].trailers, "31,Lead A_C,-800,0,7,-150.0,40.0;32,Rear_C,-1600,0,7,165.0,-45.0")

-- Missing properties and failing calls: empty fields, one note each, the event stays.
case("missing")
for _, name in ipairs({"Throttle", "Brake", "Steer", "GetVehicleLOD", "Net_MovementOwnerPC", "K2_GetActorRotation", "GetVelocity", "GetClass"}) do truck[name] = nil end
entry.VehicleState, entry.RoutePointIndex, entry.DestinationLocation = nil, nil, nil
company.TruckRoutes, world.PlayerArray = nil, {}
world.Vehicles = setmetatable({}, {__len = function() error("no list") end})
tick(40); eq(#rows(), 1, "event without optional properties")
for _, name in ipairs({"class", "heading", "speed_kmh", "throttle", "brake", "steer", "state", "route", "route_point", "destination_m", "lod", "player_m", "trailers"}) do
    eq(rows()[1][name], "", name)
end
eq(rows()[1].movement_owner, "0")
eq(select(2, read("companion-server.log"):gsub("cannot read Throttle", "")), 1, "one note for each missing property")
-- A truck whose position cannot be read has not disappeared.
local locate = truck.K2_GetActorLocation
truck.K2_GetActorLocation = function() error("unreadable") end; tick(3); eq(#rows(), 1)
truck.K2_GetActorLocation = locate; truck.x = 1000; tick(1); eq(rows()[2].reason, "moved")

-- Unusable settings disable only this feature.
directory("settings"); scene()
for _, config in ipairs({{interval_seconds = 0.5, window_seconds = 45, radius_m = 3}, {interval_seconds = 3, window_seconds = 45, radius_m = 0},
    {interval_seconds = 60, window_seconds = 45, radius_m = 3}}) do
    boot(true, config); eq(#timers, 0)
end
eq(select(2, read("companion-server.log"):gsub("stuck log not started", "")), 3)

-- The file is bounded with one previous file, and both start with the header.
case("bounded"); company.TruckRoutes[2].RouteName = str(string.rep("x", 40000))
for _ = 1, 20 do tick(16); truck.x = truck.x + 1000; tick(1) end
for _, name in ipairs({"stuck-events.tsv", "stuck-events.tsv.previous"}) do
    local text = assert(read(name), name)
    assert(#text < 600 * 1024, "not bounded"); eq(text:sub(1, 12), "record\ttime\t")
end
eq(read("stuck-events.tsv.previous.previous"), nil)

say("stuck log events, recovery, trailers, missing properties and bounds passed")
