-- Only server-side actor state; route jobs and vehicle ownership are not manifests.
local runtime = rawget(_G, "mtmod_context") and mtmod_context.runtime_root or "Z:/runtime"
local base = runtime .. "/production-export/drivers-"
local revision = 0
local context = rawget(_G, "mtmod_context")
local config = context and {
    auto_repair = context.features.auto_repair,
    repair_threshold = context.config.auto_repair.threshold,
} or {auto_repair = os.getenv("MT_ENABLE_AUTO_REPAIR") == "1", repair_threshold = 0.1}
local autoRepair = config.auto_repair == true
local repairThreshold = config.repair_threshold or 0.1
assert(type(repairThreshold) == "number" and repairThreshold >= 0 and repairThreshold <= 1,
    "repair_threshold must be between 0 and 1")
-- Compare with the float32 value used by the game (including the boundary).
repairThreshold = string.unpack("f", string.pack("f", repairThreshold))

local function valid(obj)
    return obj and obj:IsValid()
end

local function vehicleName(v)
    return (v:GetClass():GetFName():ToString():gsub("_C$", ""):gsub("^BP_", ""):gsub("_BP$", ""))
end

local function clean(v)
    return (tostring(v):gsub("[%c]", " "))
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
    local seat = character.Net_Seat
    local vehicle = valid(seat) and seat:GetOwner() or nil
    if valid(vehicle) and not vehicle:IsA("/Script/MotorTown.MTVehicle") then vehicle=nil end
    if valid(vehicle) and seat.SeatType == 1 then humanDrivers[vehicle:GetAddress()] = true end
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

-- One request per low-condition episode. The game performs maintenance and billing.
local repairPending = {}
local function serviceCompanyVehicle(company, entry, vehicle, id, note)
    local condition = vehicle.NetLC_VehicleState.Condition
    if type(condition) ~= "number" or not (condition >= 0 and condition <= 1) then return end
    if condition > repairThreshold then -- 0.1 rounded to the game's float32
        if repairPending[id] then
            repairPending[id] = nil
            note(string.format("auto-repair recovered %s condition=%.4f", id, condition))
        end
        return
    end
    if repairPending[id] then return end
    local pc = company.OwnerPC
    if not valid(pc) or not valid(pc.PlayerState) then return end
    local owner, player = company.OwnerCharacterId.CharacterGuid, pc.PlayerState.CharacterGuid
    if (owner.A | owner.B | owner.C | owner.D) == 0 or owner.A ~= player.A or owner.B ~= player.B
        or owner.C ~= player.C or owner.D ~= player.D then return end
    repairPending[id] = true
    note(string.format("auto-repair requested %s condition=%.4f", id, condition))
    pc:ServerMaintenanceCompanyVehicle(company.Guid, entry.VehicleId)
end

local function companyDrivers(rows, state, origin, trailers, humanDrivers, note)
    local system = state.Net_CompanySystem
    if not valid(system) then return end
    for i=1,#system.Server_Companies do
        local company = system.Server_Companies[i]
        if not company.bDeactivated then
            local g = company.Guid
            local companyId = string.format("%08X%08X%08X%08X",g.A & 0xffffffff,g.B & 0xffffffff,g.C & 0xffffffff,g.D & 0xffffffff)
            for n=1,#company.Vehicles do
                local entry = company.Vehicles[n]
                local v = entry.VehicleActor
                if valid(v) and not humanDrivers[v:GetAddress()] and valid(v.Controller)
                    and v.Controller:IsA("/Script/MotorTown.MTVehicleAIController") then
                    local id = "ai:" .. companyId .. ":" .. entry.VehicleId
                    actorRow(rows, {id=id,kind="ai",name="AI · " .. company.Settings.Name:ToString(),
                        vehicleName=entry.VehicleKey:ToString()},v,v,nil,origin,trailers)
                    dailyRows(rows, id, entry.DailyStats)
                    if autoRepair then
                        local ok, err = pcall(serviceCompanyVehicle, company, entry, v, id, note)
                        if not ok then note("auto-repair error " .. id .. " " .. tostring(err)) end
                    end
                end
            end
        end
    end
end

local function read(note)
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
    for i=1,#state.PlayerArray do
        local ps = state.PlayerArray[i]
        if valid(ps) and not (ps.bIsABot == true or ps.bIsABot == 1) then player(rows,ps,origin,trailers,humanDrivers) end
    end
    companyDrivers(rows, state, origin, trailers, humanDrivers, note)
    revision = revision + 1
    local file = assert(io.open(base .. revision%2 .. ".tsv", "w"))
    file:write("time\t",os.time(),"\n")
    for _, row in ipairs(rows) do file:write(row,"\n") end
    file:write("end\t",#rows,"\n")
    file:close()
end

return function(note)
    if autoRepair then note(string.format("auto-repair enabled threshold=%.6g%% billing=game-maintenance", repairThreshold * 100)) end
    local lastError
    LoopInGameThreadWithDelay(3000,function()
        local ok, err = pcall(read, note)
        if not ok and err ~= lastError then note("drivers: " .. tostring(err)) end
        lastError = not ok and err or nil
    end)
end
