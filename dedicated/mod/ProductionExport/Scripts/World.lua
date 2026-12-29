-- Read-only helpers over game objects, shared by the features.
local World = {}

function World.valid(obj) return obj and obj:IsValid() end
local valid = World.valid

function World.guid(g)
    return string.format("%08X%08X%08X%08X",g.A & 0xffffffff,g.B & 0xffffffff,g.C & 0xffffffff,g.D & 0xffffffff)
end

-- Keep a player-chosen text inside one TSV field and one line, including the
-- Unicode line breaks U+0085, U+2028 and U+2029. The ASCII controls are listed
-- because %c follows the C locale and may split UTF-8 sequences.
function World.clean(v)
    return (tostring(v):gsub("\xC2\x85", " "):gsub("\xE2\x80[\xA8\xA9]", " "):gsub("[\0-\31\127]", " "))
end

function World.humanPlayers(state, visit)
    for i=1,#state.PlayerArray do
        local ps = state.PlayerArray[i]
        if valid(ps) and not (ps.bIsABot == true or ps.bIsABot == 1) then visit(ps) end
    end
end

-- The vehicle the character sits in, and whether it is in the driver's seat.
function World.seat(character)
    local seat = character.Net_Seat
    local vehicle = valid(seat) and seat:GetOwner() or nil
    if valid(vehicle) and not vehicle:IsA("/Script/MotorTown.MTVehicle") then vehicle=nil end
    return vehicle, valid(vehicle) and seat.SeatType == 1
end

-- Hitched trailers by the address of the vehicle which pulls them.
function World.trailers(state)
    local trailers = {}
    for i=1,#state.Vehicles do
        local v = state.Vehicles[i]
        if valid(v) and valid(v.Net_Tractor) then
            local id = v.Net_Tractor:GetAddress()
            trailers[id] = trailers[id] or {}
            table.insert(trailers[id],v)
        end
    end
    return trailers
end

-- Company vehicles currently driven by the game's AI. The id is stable across ticks.
function World.aiVehicles(state, humanDrivers, visit)
    local system = state.Net_CompanySystem
    if not valid(system) then return end
    for i=1,#system.Server_Companies do
        local company = system.Server_Companies[i]
        if not company.bDeactivated then
            local companyId = World.guid(company.Guid)
            for n=1,#company.Vehicles do
                local entry = company.Vehicles[n]
                local v = entry.VehicleActor
                if valid(v) and not humanDrivers[v:GetAddress()] and valid(v.Controller)
                    and v.Controller:IsA("/Script/MotorTown.MTVehicleAIController") then
                    visit(company, entry, v, "ai:" .. companyId .. ":" .. entry.VehicleId)
                end
            end
        end
    end
end

return World
