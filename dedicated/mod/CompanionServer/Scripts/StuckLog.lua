-- Where AI company trucks stop making progress. Observation only: this file reads
-- game objects and appends to stuck-events.tsv; it calls nothing that changes the game.
-- Independent of telemetry: its own timer, gated only by features.stuck_log.
local context, root = require("Context")()
local log = require("Log")
local World = require("World")
local valid, clean = World.valid, World.clean
local path = root .. "/stuck-events.tsv"
local limit = 512 * 1024
local heartbeatInterval = 600

local interval, window, radius
local columns = {"record", "time", "event", "duration_s", "reason", "moved_m", "vehicle", "class", "x", "y", "z", "heading",
    "speed_kmh", "throttle", "brake", "steer", "state", "route", "route_point", "destination_m", "lod", "movement_owner",
    "player_m", "trailers", "path", "frame_ms", "trucks", "stuck", "no_route"}
local header = table.concat(columns, "\t") .. "\n"

local function append(row)
    local fields = {}
    for i, name in ipairs(columns) do fields[i] = clean(row[name] == nil and "" or row[name]) end
    local f = assert(io.open(path, "a"))
    if f:seek("end") >= limit then
        f:close()
        os.remove(path .. ".previous")
        -- Stay bounded even if the old file cannot be kept.
        if not os.rename(path, path .. ".previous") then os.remove(path) end
        f = assert(io.open(path, "a"))
    end
    local line = table.concat(fields, "\t") .. "\n"
    local written, err = f:write(f:seek("end") == 0 and header or "", line)
    local closed, closeErr = f:close()
    assert(written, err)
    assert(closed, closeErr)
end
local function write(row) log.guarded("stuck log write", append, row) end

-- A field this game build does not have, or has as something else, stays empty and
-- is named once in the mod log. A missing property reads as an invalid object.
local missing = {}
local function field(name, kind, fn, ...)
    local ok, value = pcall(fn, ...)
    if ok and type(value) == kind and value == value then return value end
    if not missing[name] then
        missing[name] = true
        log.note("stuck log cannot read " .. name .. ", leaving it empty")
    end
end
local function property(object, name) return object[name] end
local function className(v) return v:GetClass():GetFName():ToString() end
local function yaw(v) return v:K2_GetActorRotation().Yaw end
local function lod(v) return v:GetVehicleLOD() end
local function velocity(v)
    local value = v:GetVelocity()
    return math.sqrt(value.X^2 + value.Y^2) * 0.036
end
local function position(v, origin)
    local p = v:K2_GetActorLocation()
    return {x = p.X + origin.X, y = p.Y + origin.Y, z = p.Z + origin.Z}
end
local function metres(a, b) return math.sqrt((a.x-b.x)^2 + (a.y-b.y)^2 + (a.z-b.z)^2) / 100 end
local function round(format, value) return value and string.format(format, value) or "" end

local function destination(entry, from)
    local p = entry.DestinationLocation
    if p.X == 0 and p.Y == 0 and p.Z == 0 then return -1 end -- not set
    return metres(from, {x = p.X, y = p.Y, z = p.Z})
end

local function routeName(company, id)
    for _, kind in ipairs({"TruckRoutes", "BusRoutes"}) do
        for i=1,#company[kind] do
            local route = company[kind][i]
            if World.guid(route.Guid) == id then return {name = route.RouteName:ToString(), bus = kind == "BusRoutes"} end
        end
    end
    return {} -- assigned, but not in the lists
end
-- The lists are searched again only when the vehicle got another route.
local function findRoute(truck, company, entry)
    local id = field("RouteGuid", "string", function() return World.guid(entry.Setting.RouteGuid) end)
    if id == truck.routeId then return end
    truck.routeId, truck.route, truck.bus = nil, nil, false
    if not id or not id:find("[^0]") then return end
    local route = field("company routes", "table", routeName, company, id) or {}
    truck.routeId, truck.route, truck.bus = id, route.name, route.bus
end

-- Trailers in order from the truck. The angle is to the vehicle directly in front,
-- -180 to 180 degrees, 0 when straight.
local function readTrailers(v, heading, trailers, origin)
    local list, seen = {}, {[v:GetAddress()] = true}
    local function follow(front, frontHeading)
        for _, t in ipairs(trailers[front:GetAddress()] or {}) do
            if not seen[t:GetAddress()] then
                seen[t:GetAddress()] = true
                local own = field("trailer heading", "number", yaw, t)
                list[#list+1] = {id = field("trailer Net_VehicleId", "number", property, t, "Net_VehicleId"),
                    class = field("trailer class", "string", className, t),
                    at = field("trailer position", "table", position, t, origin), heading = own,
                    angle = own and frontHeading and (own - frontHeading + 180) % 360 - 180}
                follow(t, own)
            end
        end
    end
    follow(v, heading)
    return list
end

local function sample(truck, entry, v, now, scan)
    local at = position(v, scan.origin)
    local heading = field("heading", "number", yaw, v)
    local nearest
    for _, p in ipairs(scan.players) do
        local distance = metres(at, p)
        if not nearest or distance < nearest then nearest = distance end
    end
    return {time = now, at = at, heading = heading, class = field("class", "string", className, v),
        speed = field("speed", "number", velocity, v),
        throttle = field("Throttle", "number", property, v, "Throttle"),
        brake = field("Brake", "number", property, v, "Brake"),
        steer = field("Steer", "number", property, v, "Steer"),
        state = field("VehicleState", "number", property, entry, "VehicleState"),
        route = truck.route, point = field("RoutePointIndex", "number", property, entry, "RoutePointIndex"),
        destination = field("DestinationLocation", "number", destination, entry, at),
        lod = field("GetVehicleLOD", "number", lod, v),
        owner = field("Net_MovementOwnerPC", "boolean", function() return valid(v.Net_MovementOwnerPC) == true end),
        player = nearest,
        trailers = field("trailers", "table", function()
            return readTrailers(v, heading, scan.trailers, scan.origin)
        end)}
end

local function trailerText(list)
    local items = {}
    for i, t in ipairs(list or {}) do
        items[i] = table.concat({t.id or "", (t.class or ""):gsub("[,;]", " "), round("%.0f", t.at and t.at.x), round("%.0f", t.at and t.at.y),
            round("%.0f", t.at and t.at.z), round("%.1f", t.heading), round("%.1f", t.angle)}, ",")
    end
    return table.concat(items, ";")
end

-- Where the truck was one window, two thirds and one third of a window ago.
local function pathText(samples, now)
    local items = {}
    for i, age in ipairs({window, window * 2 / 3, window / 3}) do
        local best
        for _, s in ipairs(samples) do
            if not best or math.abs(now - s.time - age) < math.abs(now - best.time - age) then best = s end
        end
        items[i] = string.format("-%d:%.0f,%.0f,%.0f", now - best.time, best.at.x, best.at.y, best.at.z)
    end
    return table.concat(items, ";")
end

local function row(record, id, s, extra)
    local result = {record = record, vehicle = id, class = s.class,
        x = round("%.0f", s.at.x), y = round("%.0f", s.at.y), z = round("%.0f", s.at.z), heading = round("%.1f", s.heading),
        speed_kmh = round("%.1f", s.speed), throttle = round("%.2f", s.throttle), brake = round("%.2f", s.brake),
        steer = round("%.2f", s.steer), state = s.state, route = s.route, route_point = s.point,
        destination_m = s.destination and s.destination >= 0 and round("%.0f", s.destination) or "", lod = s.lod,
        movement_owner = s.owner ~= nil and (s.owner and 1 or 0) or "", player_m = round("%.0f", s.player),
        trailers = trailerText(s.trailers)}
    for k, value in pairs(extra) do result[k] = value end
    return result
end

local trucks = {}
local session, events = nil, 0
local function recovered(id, truck, now, reason, s)
    write(row("recovered", id, s, {time = now, event = truck.event, duration_s = now - truck.since, reason = reason,
        moved_m = round("%.1f", metres(s.at, truck.anchor))}))
    truck.event = nil
end

local function observe(company, entry, v, id, now, scan)
    local truck = trucks[id] or {samples = {}}
    trucks[id] = truck
    -- Seen, even if a read below fails: an unreadable truck has not disappeared.
    truck.seen = now
    findRoute(truck, company, entry)
    if truck.bus then return end
    local s = sample(truck, entry, v, now, scan)
    local samples = truck.samples
    local last = samples[#samples]
    -- Nothing is known about a gap, and nothing counts while there is no route.
    if last and (now < last.time or now - last.time > math.max(3 * interval, 15)) or not truck.routeId then
        samples = {}
        truck.samples = samples
    end
    samples[#samples+1] = s
    while samples[2] and now - samples[2].time >= window do table.remove(samples, 1) end
    if truck.event then
        if metres(s.at, truck.anchor) > radius then recovered(id, truck, now, "moved", s) end
        return
    end
    if not truck.routeId or now - samples[1].time < window then return end
    for _, old in ipairs(samples) do
        if metres(s.at, old.at) >= radius then return end
    end
    events = events + 1
    truck.event, truck.since, truck.anchor = session .. "-" .. events, now, s.at
    write(row("stuck", id, s, {time = now, event = truck.event, path = pathText(samples, now), frame_ms = scan.frame()}))
end

local state, statics, heartbeat
local function tick()
    -- FindFirstOf searches all objects, so keep the game state while it lives.
    if not valid(state) then state = FindFirstOf("MotorTownGameState") end
    if not valid(state) or not valid(state.Net_CompanySystem) then return end
    if not valid(statics) then statics = StaticFindObject("/Script/Engine.Default__GameplayStatics") end
    local now = os.time()
    local origin = statics:GetWorldOriginLocation(state)
    local humanDrivers, players = {}, {}
    World.humanPlayers(state, function(ps)
        log.guarded("stuck log player", function()
            if not valid(ps.Character) then return end
            local vehicle, driving = World.seat(ps.Character)
            if driving then humanDrivers[vehicle:GetAddress()] = true end
            players[#players+1] = position(valid(vehicle) and vehicle or ps.Character, origin)
        end)
    end)
    -- One walk over the vehicles per tick, also when it fails.
    local listed, hitched = pcall(World.trailers, state)
    local scan = {origin = origin, players = players,
        trailers = listed and hitched or nil,
        frame = function()
            return round("%.1f", field("GetWorldDeltaSeconds", "number", function()
                return statics:GetWorldDeltaSeconds(state) * 1000
            end))
        end}
    World.aiVehicles(state, humanDrivers, function(company, entry, v, id)
        log.guarded("stuck log " .. id, observe, company, entry, v, id, now, scan)
    end)
    local observed, stuck, noRoute = 0, 0, 0
    for id, truck in pairs(trucks) do
        if truck.seen ~= now then
            if truck.event then recovered(id, truck, now, "gone", truck.samples[#truck.samples]) end
            trucks[id] = nil
        elseif not truck.bus then
            observed = observed + 1
            if truck.event then stuck = stuck + 1 end
            if not truck.routeId then noRoute = noRoute + 1 end
        end
    end
    if not heartbeat or now < heartbeat or now - heartbeat >= heartbeatInterval then
        heartbeat = now
        write({record = "heartbeat", time = now, trucks = observed, stuck = stuck, no_route = noRoute, frame_ms = scan.frame()})
    end
end

local function between(name, low, high, whole)
    local value = context.config.stuck_log[name]
    assert(type(value) == "number" and value >= low and value <= high and (not whole or value == math.floor(value)),
        "stuck_log." .. name .. " must be a " .. (whole and "whole " or "") .. "number between " .. low .. " and " .. high)
    return value
end

local function start()
    interval = between("interval_seconds", 1, 60, true)
    window = between("window_seconds", 10, 600, true)
    radius = between("radius_m", 0.5, 50)
    assert(window >= 3 * interval, "stuck_log.window_seconds must be at least three intervals")
    session = os.time()
    log.note(string.format("stuck log enabled interval=%ds window=%ds radius=%.6gm", interval, window, radius))
    LoopInGameThreadWithDelay(math.floor(interval * 1000), function() log.guarded("stuck log", tick) end)
end

return {start=start}
