-- Game-billed maintenance for low-condition AI company vehicles. Independent of
-- telemetry: its own timer, gated only by features.auto_repair.
local context = require("Context")()
local log = require("Log")
local World = require("World")
local valid = World.valid

local threshold
-- One request per low-condition episode. The game performs maintenance and billing.
local repairPending = {}
local function service(company, entry, vehicle, id)
    local condition = vehicle.NetLC_VehicleState.Condition
    if type(condition) ~= "number" or not (condition >= 0 and condition <= 1) then return end
    if condition > threshold then
        if repairPending[id] then
            repairPending[id] = nil
            log.note(string.format("auto-repair recovered %s condition=%.4f", id, condition))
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
    log.note(string.format("auto-repair requested %s condition=%.4f", id, condition))
    pc:ServerMaintenanceCompanyVehicle(company.Guid, entry.VehicleId)
end

local function tick()
    local state = FindFirstOf("MotorTownGameState")
    if not valid(state) or not valid(state.Net_DeliverySystem) then return end
    -- If any player's seat cannot be read, repair nothing on this tick.
    local humanDrivers = {}
    World.humanPlayers(state, function(ps)
        if not valid(ps.Character) then return end
        local vehicle, driving = World.seat(ps.Character)
        if driving then humanDrivers[vehicle:GetAddress()] = true end
    end)
    World.aiVehicles(state, humanDrivers, function(company, entry, vehicle, id)
        log.guarded("auto-repair " .. id, service, company, entry, vehicle, id)
    end)
end

local function start()
    local value = context.config.auto_repair.threshold
    assert(type(value) == "number" and value >= 0 and value <= 1, "auto_repair.threshold must be between 0 and 1")
    -- Compare with the float32 value used by the game (including the boundary).
    threshold = string.unpack("f", string.pack("f", value))
    log.note(string.format("auto-repair enabled threshold=%.6g%% billing=game-maintenance", threshold * 100))
    LoopInGameThreadWithDelay(3000, function() log.guarded("auto-repair", tick) end)
end

return {start=start}
