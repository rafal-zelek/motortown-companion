-- Only server-side actor state; route jobs and vehicle ownership are not manifests.
local _, root = require("Context")()
local log = require("Log")
local World = require("World")
local valid, clean = World.valid, World.clean
local base = root .. "/drivers-"
local revision = 0

local function vehicleName(v)
    return (v:GetClass():GetFName():ToString():gsub("_C$", ""):gsub("^BP_", ""):gsub("_BP$", ""))
end

local function addActor(items, seen, actor)
    if not valid(actor) then return end
    local id = actor:GetAddress()
    if seen[id] then return end
    seen[id] = true
    local key = actor.Net_CargoKey:ToString()
    if key == "None" then error("Cargo key unavailable") end
    items[key] = (items[key] or 0) + 1
end

local fluids = {"Gasoline", "Diesel", "Water"}
local function loadVehicle(items, seen, v)
    for i=1,#v.CargoSpaces do
        local space = v.CargoSpaces[i]
        if valid(space) then
            for j=1,#space.Net_Cargos do addActor(items, seen, space.Net_Cargos[j]) end
            for j=1,#space.Net_DroppedCargos do addActor(items, seen, space.Net_DroppedCargos[j]) end
            local fluid = fluids[space.Net_LoadedItemType]
            if fluid and space.Net_LoadedItemVolume > 0 then
                local key = fluid .. " (volume)"
                items[key] = (items[key] or 0) + space.Net_LoadedItemVolume
            end
        end
    end
end

local function manifest(vehicle, character, trailers)
    local items, seen = {}, {}
    local function collect(v)
        if seen[v:GetAddress()] then return end
        seen[v:GetAddress()] = true
        loadVehicle(items, seen, v)
        for _, trailer in ipairs(trailers[v:GetAddress()] or {}) do collect(trailer) end
    end
    if valid(vehicle) then collect(vehicle) end
    if valid(character) then addActor(items, seen, character.Net_Cargo) end
    return items
end

local function actorRow(rows, info, actor, vehicle, character, origin, trailers)
    local pos = actor:K2_GetActorLocation()
    local velocity = actor:GetVelocity()
    local speed = math.sqrt(velocity.X^2 + velocity.Y^2)
    local heading = speed > 10 and math.deg(math.atan(velocity.Y,velocity.X)) or actor:K2_GetActorRotation().Yaw
    local ok, items = pcall(manifest, vehicle, character, trailers)
    local row = {info.id, info.kind, clean(info.name), pos.X+origin.X, pos.Y+origin.Y, heading,
        speed * 0.036, valid(vehicle) and clean(info.vehicleName or vehicleName(vehicle)) or "", ok and "known" or "unknown"}
    rows[#rows+1] = "actor\t" .. table.concat(row, "\t")
    if ok then
        for key, qty in pairs(items) do rows[#rows+1] = table.concat({"cargo", info.id, clean(key), qty}, "\t") end
    end
end

local function player(rows, ps, origin, trailers, humanDrivers)
    local character = ps.Character
    if not valid(character) then return end
    local vehicle, driving = World.seat(character)
    if driving then humanDrivers[vehicle:GetAddress()] = true end
    local actor = valid(vehicle) and vehicle or character
    local model = ps.VehicleKey:ToString()
    if model == "None" or model == "" then model = nil end
    local g = ps.CharacterGuid
    local id = string.format("player:%08X%08X%08X%08X",g.A & 0xffffffff,g.B & 0xffffffff,g.C & 0xffffffff,g.D & 0xffffffff)
    actorRow(rows,{id=id,kind="player",name=ps:GetPlayerName():ToString(),vehicleName=model},actor,vehicle,character,origin,trailers)
end

local function dailyRows(rows, id, days)
    for i=1,#days do
        local day = days[i]
        local delivered = 0
        for j=1,#day.CargoStats do
            delivered = delivered + day.CargoStats[j].NumCargo
        end
        rows[#rows+1] = table.concat({"day", id, #days-i, day.TotalIncome, day.TotalCost,
            delivered, day.PassengerStat.NumPassengers}, "\t")
    end
end

local function companyDrivers(rows, state, origin, trailers, humanDrivers)
    World.aiVehicles(state, humanDrivers, function(company, entry, v, id)
        actorRow(rows, {id=id,kind="ai",name="AI · " .. company.Settings.Name:ToString(),
            vehicleName=entry.VehicleKey:ToString()},v,v,nil,origin,trailers)
        dailyRows(rows, id, entry.DailyStats)
    end)
end

local function read()
    local state = FindFirstOf("MotorTownGameState")
    if not valid(state) or not valid(state.Net_DeliverySystem) then return end
    local statics = StaticFindObject("/Script/Engine.Default__GameplayStatics")
    local origin = statics:GetWorldOriginLocation(state)
    local trailers, rows, humanDrivers = {}, {}, {}
    for i=1,#state.Vehicles do
        local v = state.Vehicles[i]
        if valid(v) and valid(v.Net_Tractor) then
            local id = v.Net_Tractor:GetAddress()
            trailers[id] = trailers[id] or {}
            table.insert(trailers[id],v)
        end
    end
    World.humanPlayers(state, function(ps) player(rows,ps,origin,trailers,humanDrivers) end)
    companyDrivers(rows, state, origin, trailers, humanDrivers)
    revision = revision + 1
    log.export("drivers", function()
        log.write(base .. revision%2 .. ".tsv", "w", "time\t", os.time(), "\n",
            #rows > 0 and table.concat(rows,"\n") .. "\n" or "", "end\t", #rows, "\n")
    end)
end

return function()
    LoopInGameThreadWithDelay(3000, function() log.guarded("drivers", read) end)
end
