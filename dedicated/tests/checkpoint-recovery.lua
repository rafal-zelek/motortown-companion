-- What must never cost a player a vehicle or hand it to somebody else: late or
-- lost directories, partial observations, spent login rows, foreign accounts,
-- crashes that empty both slots, and vehicles which cannot be read.
-- Run from dedicated with Lua 5.4 and a fresh temp directory argument.
-- Every case runs even if an earlier one fails; the failures are listed together.
package.path = "mod/ProductionExport/Scripts/?.lua;" .. package.path
local root = assert(arg[1])
local temp, gone = root .. "/", root .. ".gone"
local open, remove, rename = io.open, os.remove, os.rename
local now = 100000
os.time = function() return now end
local function eq(a, b, why) if a ~= b then error((why or "") .. ": " .. tostring(a) .. " ~= " .. tostring(b), 2) end end
local function read(name) local f = open(temp .. name, "rb"); if not f then return end; local d = f:read("a"); f:close(); return d end
local function write(name, data) local f = assert(open(temp .. name, "wb")); f:write(data); f:close() end

-- A small world with exact call counts.
local G = function(n) return {A = n, B = 0, C = 0, D = 0} end
local hex = function(n) return string.format("%08X000000000000000000000000", n) end
local obj = function(v) v.IsValid = function() return true end; return v end
local str = function(v) return {ToString = function() return v end} end
local nothing = {IsValid = function() return false end}
local address = 1000
local function addressed(v) address = address + 1; local mine = address; v.GetAddress = function() return mine end; return obj(v) end
local calls, log, state, loop, world
local function vehicle(id, account, owner)
    local class = obj({GetFName = function() return str("CaravanTrailer_C") end})
    local v = addressed({Net_VehicleId = id, Net_OwnerCompanyGuid = G(0), CargoSpaces = {}, Net_Seats = {}, x = id * 10,
        Net_OwnerCharacterId = {CharacterGuid = G(owner or 7), UniqueNetId = str(account or "steam7")}, GetClass = function() return class end})
    v.K2_GetActorLocation = function() return {X = v.x, Y = 0, Z = 0} end
    v.K2_GetActorRotation = function() return {Pitch = 0, Yaw = 0, Roll = 0} end
    return v
end
local function called(name, value) calls[name] = calls[name] or {}; table.insert(calls[name], value) end
local function count(name) return #(calls[name] or {}) end
local function player(id)
    local ps = addressed({CharacterGuid = G(id or 7), OwnCompanyGuid = G(8), Character = obj({})})
    local pc = addressed({PlayerState = ps})
    pc.ClientSpawnVehicle = function(_, vehicleId) called("spawn", vehicleId) end
    pc.ServerAttachTrailer = function(_, tractor, trailer)
        called("hitch", trailer.Net_VehicleId)
        if ps.onHitch then ps.onHitch(tractor, trailer) end
    end
    pc.ServerLoadCargo = function(_, cargo) called("cargo", cargo.Net_DeliveryId) end
    pc.ServerHandoverToCompanyAI = function(_, a)
        called("worker", a.Net_VehicleId)
        if ps.onHandover then ps.onHandover(a) end
    end
    pc.ClientSaveVehicles = function() end
    ps.GetPlayerController = function() return pc end
    ps.pc = pc
    return ps
end
local function company(ps, account, ...)
    local route = {Guid = G(9), RouteName = str("Supply"), DeliveryPoints = {}}
    local c = {Guid = G(8), OwnerPC = ps.pc, OwnerCharacterId = {CharacterGuid = ps.CharacterGuid, UniqueNetId = str(account)},
        TruckRoutes = {route}, BusRoutes = {}, Vehicles = {}}
    for i, id in ipairs({...}) do
        local a = vehicle(id, account); a.Net_OwnerCompanyGuid = G(8)
        c.Vehicles[i] = {VehicleId = id, VehicleActor = a, VehicleState = 2, VehicleKey = str("Truck"),
            Setting = {RouteGuid = route.Guid}, RoutePointIndex = 1}
    end
    return c
end
function FindFirstOf() return state end
function StaticFindObject() return {GetWorldOriginLocation = function() return {X = 0, Y = 0, Z = 0} end} end
RegisterHook = function() end
LoopInGameThreadWithDelay = function(_, fn) loop = fn end
local function boot(interval)
    calls, log = {}, {}
    mtmod_context = {features = {resume = true}, config = {resume = {checkpoint_interval = interval or 5}}, data_root = root}
    package.loaded.Checkpoint, package.loaded.CheckpointStore = nil, nil
    require("Checkpoint").start(function(m) log[#log+1] = m end)
end
local function tick(seconds) for _ = 1, seconds or 1 do now = now + 1; loop() end end
local function scene(ps, vehicles, c)
    state.PlayerArray, state.Vehicles, state.Net_CompanySystem.Server_Companies = {ps}, vehicles or {}, {c}
end
local function name(slot, owner) return "fleet-" .. hex(world) .. "-" .. hex(owner or 7) .. "-" .. slot end
local function logged(text) local n = 0; for _, m in ipairs(log) do if m:find(text, 1, true) then n = n + 1 end end; return n end
-- What a new process would resume, straight from the two slots: "id" or "wid", sorted.
local function generation(slot)
    local data = read(name(slot))
    if not data then return end
    local seq, body = data:match("^v2\t(%d+)\n(.-)end\t%d+\t%d+\n$")
    local rows = {}
    for line in (body or ""):gmatch("([^\n]+)") do
        local fields = {}
        for value in (line .. "\t"):gmatch("(.-)\t") do fields[#fields+1] = value end
        rows[(fields[1] == "worker" and "w" or "") .. fields[2]] = fields
    end
    return tonumber(seq), rows
end
local function rows()
    local a, x = generation(0)
    local b, y = generation(1)
    return (a or 0) > (b or 0) and x or y or {}
end
local function ids(list)
    local out = {}
    for id in pairs(list or rows()) do out[#out+1] = id end
    table.sort(out)
    return table.concat(out, " ")
end
-- fields: id, kind, account, parent, manifest
local function row(id, account, parent, manifest)
    return table.concat({"personal", id, "CaravanTrailer_C", "", "", "", "-1", id * 10, "0", "0", "0,0,0", parent or "", hex(7),
        account or "steam7", manifest or ""}, "\t")
end
local function worker(id, account)
    return table.concat({"worker", id, "Truck", hex(8), hex(9), "Supply;0", "1", "0", "0", "0", "0,0,0", "", hex(7), account or "", ""}, "\t")
end
local function file(seq, ...)
    return "v2\t" .. seq .. "\n" .. table.concat({...}, "\n") .. "\nend\t" .. seq .. "\t" .. select("#", ...) .. "\n"
end
-- A vehicle this controller uses: proof of its account.
local function driven(ps, id, account) local v = vehicle(id, account); v.Server_LastPlayerController = ps.pc; return v end

local failures, total = {}, 0
local function case(title, fn)
    total = total + 1
    now = now + 10000
    world = 100 + total
    state = obj({Net_WorldGuid = G(world), PlayerArray = {}, Vehicles = {}, Net_CompanySystem = obj({Server_Companies = {}})})
    local ok, err = pcall(fn)
    io.open, os.remove, os.rename = open, remove, rename
    rename(gone, root)
    if not ok then failures[#failures+1] = title .. " -- " .. tostring(err) end
end

-- 1. The directory comes and goes.
for label, code in pairs({["as ENOENT"] = 2, ["with a foreign errno"] = 3}) do
    case("directory missing at start returns with files " .. label, function()
        write(name(1), file(1, row(11), row(12), row(13)))
        assert(rename(root, gone))
        io.open = function(p, m)
            local f, err = open(p, m)
            if not f then return nil, err, code end
            return f
        end
        local ps = player(); scene(ps, {driven(ps, 14)}); boot(); tick(40)
        eq(count("spawn"), 0, "resumed from nothing")
        assert(rename(gone, root)); tick(6)
        eq(ids(generation(1) and select(2, generation(1))), "11 12 13", "saved fleet touched")
        tick(60)
        eq(count("spawn"), 3, "resume after the directory returned"); eq(ids(), "11 12 13 14", "merged fleet")
        eq(logged("missing or not writable"), 1, "log")
    end)
end
case("directory missing at start returns empty", function()
    assert(rename(root, gone))
    scene(player(), {vehicle(11)}); boot(); tick(20)
    assert(rename(gone, root)); tick(12)
    eq(ids(), "11", "saving starts"); eq(logged("missing or not writable"), 1)
end)
case("directory mounted over an empty writable one", function()
    local ps = player(); scene(ps, {driven(ps, 14)}); boot(); tick(3)
    remove(temp .. name(0)); remove(temp .. name(1))
    write(name(0), file(4, row(11), row(12))); write(name(1), file(5, row(11), row(12), row(13)))
    state.Vehicles[1].x = 999; tick(8)
    eq(generation(1), 5, "newest found generation"); eq(ids(select(2, generation(1))), "11 12 13")
    tick(60)
    eq(count("spawn"), 3, "found fleet not resumed"); eq(ids(), "11 12 13 14")
    assert(generation(0) > 5 or generation(1) > 5, "sequence did not continue")
end)
case("files appear just before a logout", function()
    local ps = player(); scene(ps, {vehicle(14)}); boot(); tick(1)
    state.Vehicles[1].x = 5; tick(5); state.Vehicles[1].x = 6
    remove(temp .. name(0)); remove(temp .. name(1))
    write(name(1), file(9, row(11)))
    tick(5); state.PlayerArray = {}; tick(1)
    eq(ids(), "11 14", "logout superseded a generation it had not loaded")
end)
case("directory disappears during a session and returns", function()
    local ps = player(); scene(ps, {vehicle(11), vehicle(12)}); boot(); tick(1)
    assert(rename(root, gone))
    state.Vehicles[1].x = 5; tick(30); state.Vehicles[1].x = 6; tick(30)
    assert(rename(gone, root)); tick(6)
    eq(ids(), "11 12"); eq(rows()["11"][8], "6.0", "saving did not continue"); eq(generation(0), 2, "own generation adopted again")
    eq(count("spawn"), 0)
end)
case("parked fleet is written again after the files vanish", function()
    scene(player(), {vehicle(11)}); boot(); tick(1)
    remove(temp .. name(1)); tick(70); eq(ids(), "11")
end)
case("losing the latest slot continues beside the surviving one", function()
    scene(player(), {vehicle(11)}); boot(); tick(1)
    state.Vehicles[1].x = 5; tick(5); eq(generation(0), 2)
    write(name(0), "v2\t2\ntorn"); tick(65)
    eq(generation(0), 2, "rewritten"); eq(generation(1), 1, "the surviving slot was replaced"); eq(logged("had not loaded"), 0)
end)

-- 2. Not observed is not empty.
case("company missing for a while keeps its workers", function()
    local ps = player(); local c = company(ps, "steam7", 21, 22)
    scene(ps, {vehicle(11)}, c); boot(); tick(1); eq(ids(), "11 w21 w22")
    c.OwnerPC = nothing; state.Vehicles[1].x = 5; tick(300); eq(rows()["11"][8], "5.0"); eq(ids(), "11 w21 w22", "company unknown")
    c.OwnerPC = ps.pc; c.Vehicles = {}; tick(6); eq(ids(), "11", "a company read without workers")
end)
case("a worker whose actor or route list is missing is kept", function()
    local ps = player(); local c = company(ps, "steam7", 21, 22, 23)
    scene(ps, {vehicle(11)}, c); boot(); tick(1)
    c.Vehicles[1].VehicleActor = nothing; state.Vehicles[1].x = 5; tick(5); eq(ids(), "11 w21 w22 w23", "actor")
    local routes = c.TruckRoutes; c.TruckRoutes = {}; state.Vehicles[1].x = 6; tick(5); eq(ids(), "11 w21 w22 w23", "routes")
    c.TruckRoutes = routes; c.Vehicles[2].VehicleState = 1
    c.Vehicles[3].VehicleActor.K2_GetActorLocation = function() error("broken worker") end
    tick(5); eq(ids(), "11 w21 w23", "only the vehicle taken from the AI leaves"); eq(logged("broken worker"), 1)
    c.Vehicles[1].VehicleState = 0; tick(30); eq(ids(), "11 w21 w23", "not in the world yet")
    tick(60); eq(ids(), "11 w23", "gone for good")
end)
case("another unreadable company hides nothing", function()
    local ps = player(); local c = company(ps, "steam7", 21)
    scene(ps, {}, c); table.insert(state.Net_CompanySystem.Server_Companies, 1, setmetatable({}, {__index = function() error("broken company") end}))
    boot(); tick(1); eq(ids(), "w21")
end)
case("a personal vehicle missing from one sample is kept", function()
    local ps = player(); scene(ps, {vehicle(11), vehicle(12)}); boot(); tick(1)
    local all = state.Vehicles
    state.Vehicles = {all[1]}; all[1].x = 5; tick(5); eq(ids(), "11 12", "first sample without it")
    state.Vehicles = all; tick(5); state.Vehicles = {all[1]}; tick(10); eq(ids(), "11", "confirmed absence")
    state.Vehicles = all; tick(5); eq(ids(), "11 12")
    state.Vehicles = {all[1], nothing}; tick(30); eq(ids(), "11 12", "list with an unattributable entry")
    tick(60); eq(ids(), "11", "an unattributable entry cannot keep it forever")
    state.Vehicles = all; tick(5); all[2].Net_OwnerCharacterId.CharacterGuid = G(0); tick(30); eq(ids(), "11 12", "owner not known")
end)
case("a logout which empties the world first loses nothing", function()
    local ps = player(); scene(ps, {vehicle(11), vehicle(12)}); boot(); tick(1)
    state.Vehicles = {}; tick(5); state.PlayerArray = {}; tick(1); eq(ids(), "11 12")
end)
case("a vehicle which cannot be read keeps its row, the others are saved", function()
    scene(player(), {vehicle(11), vehicle(12)}); boot(); tick(1)
    state.Vehicles[1].K2_GetActorLocation = function() error("broken actor") end
    state.Vehicles[2].x = 5; tick(100)
    eq(ids(), "11 12"); eq(rows()["12"][8], "5.0"); eq(logged("broken actor"), 1)
end)
case("hitch, account and cargo of a vehicle are not lost to a gap", function()
    local ps = player(); local tractor, trailer = vehicle(11), vehicle(12)
    local item = addressed({Net_DeliveryId = 123, Net_CargoKey = str("Toys"), GetFullName = function() return "Cargo_1" end})
    local space = obj({Net_Cargos = {item}, Net_DroppedCargos = {}})
    trailer.Net_Tractor = tractor; trailer.CargoSpaces = {space}
    scene(ps, {tractor, trailer}); boot(); tick(1)
    local saved = rows()["12"][15]; assert(saved:find("Cargo_1", 1, true)); eq(rows()["12"][12], "11")
    trailer.x = 1; trailer.Net_OwnerCharacterId.UniqueNetId = str(""); trailer.CargoSpaces = {nothing}
    state.Vehicles = {trailer}; trailer.Net_Tractor = nil; tick(5)
    eq(rows()["12"][8], "1.0"); eq(rows()["12"][14], "steam7", "account"); eq(rows()["12"][15], saved, "cargo slot"); eq(rows()["12"][12], "11", "hitch")
    trailer.CargoSpaces = {space}; space.Net_Cargos = {nothing}; trailer.x = 2; tick(5); eq(rows()["12"][15], saved, "cargo entry")
    space.Net_Cargos = {}; state.Vehicles = {tractor, trailer}; tick(5)
    eq(rows()["12"][15], "", "observed without cargo"); eq(rows()["12"][12], "", "observed without a hitch")
end)

-- 3. Rows from the login are spent once.
local function seat(ps, a) ps.Character.Net_Seat = obj({GetOwner = function() return a end}) end
case("a truck taken over from the AI is not handed back", function()
    for _, how in ipairs({"ai first", "driven at login"}) do
        write(name(1), file(1, row(12), worker(21))); remove(temp .. name(0))
        local ps = player(); local c = company(ps, "steam7", 21); local v = c.Vehicles[1]
        scene(ps, {}, c); seat(ps, v.VehicleActor) -- trailer 12 stays missing while the player sits
        if how == "driven at login" then v.VehicleState = 1; v.VehicleActor.Net_Seats = {{bHasCharacter = true}} end
        boot(); tick(20)
        v.VehicleState = 1; v.VehicleActor.Net_Seats = {{bHasCharacter = true}}; tick(560)
        v.VehicleActor.Net_Seats = {}; tick(700)
        eq(count("worker"), 0, how); eq(count("spawn"), 0); eq(ids(), "12", how .. " checkpoint")
    end
end)
case("a truck seen with the AI between two samples is not handed over", function()
    write(name(1), file(1, row(12), worker(21)))
    local ps = player(); local c = company(ps, "steam7", 21); local v = c.Vehicles[1]; v.VehicleState = 0
    scene(ps, {}, c); boot(60); tick(20); v.VehicleState = 2; tick(2); v.VehicleState = 1; tick(100)
    eq(count("worker"), 0)
end)
case("resuming ends after a bounded time and keeps the rows", function()
    write(name(1), file(1, row(12)))
    local ps = player(); local truck = driven(ps, 13); scene(ps, {truck}); seat(ps, truck); boot(); tick(700)
    ps.Character.Net_Seat = nil; tick(60)
    eq(count("spawn"), 0, "login rows applied late"); eq(ids(), "12 13"); eq(logged("gave up on 1 vehicle"), 1)
end)
case("resuming within the limit still waits for the player to get out", function()
    write(name(1), file(1, row(12)))
    local ps = player(); local truck = driven(ps, 13); scene(ps, {truck}); seat(ps, truck); boot(); tick(500)
    eq(count("spawn"), 0); ps.Character.Net_Seat = nil; tick(10); eq(count("spawn"), 1)
end)
case("a failing resume does not suspend saving forever", function()
    write(name(1), file(1, row(12)))
    local ps = player(); local truck = driven(ps, 13); scene(ps, {truck})
    truck.Net_OwnerCharacterId.UniqueNetId.ToString = function() if now % 2 == 0 then error("unreadable account") end; return "steam7" end
    boot(); tick(5); truck.Net_OwnerCharacterId.UniqueNetId.ToString = function() error("unreadable account") end
    tick(620); truck.Net_OwnerCharacterId.UniqueNetId = str("steam7"); truck.x = 77; tick(6)
    eq(ids(), "12 13"); eq(rows()["13"][8], "77.0")
end)
case("a vehicle put away or unhitched during the resume stays that way", function()
    write(name(1), file(1, row(11), row(12, nil, 11), row(13), row(14)))
    local ps = player(); local tractor, trailer, other = driven(ps, 11), vehicle(12), vehicle(13)
    trailer.Net_Tractor = tractor; scene(ps, {tractor, trailer, other}); seat(ps, tractor); boot(); tick(20)
    trailer.Net_Tractor = nil; state.Vehicles = {tractor, trailer}; ps.Character.Net_Seat = nil; tick(30)
    eq(count("hitch"), 0, "hitched again"); eq(count("spawn"), 1); eq(calls.spawn[1], 14, "spawned again")
end)

-- 4. Identity. Each case has a control which shows that the call is otherwise made.
local function hitchScene(live, saved)
    remove(temp .. name(0))
    write(name(1), file(1, row(11, saved), row(12, saved, 11), row(15, "steam7"), row(16, "steam666")))
    local ps = player(); scene(ps, {live and driven(ps, 11, live) or vehicle(11, saved), vehicle(12, live or saved)})
    boot(); tick(40)
end
case("hitch needs the saved account", function()
    hitchScene("steam7", "steam7"); eq(count("hitch"), 1, "control")
    hitchScene("steam666", "steam7"); eq(count("hitch"), 0, "wrong account")
    hitchScene(nil, "steam7"); eq(count("hitch"), 0, "no proven account")
end)
case("spawn needs the saved account", function()
    hitchScene("steam7", "steam7"); eq(count("spawn"), 1); eq(calls.spawn[1], 15)
    hitchScene("steam666", "steam666"); eq(count("spawn"), 1); eq(calls.spawn[1], 16)
    hitchScene(nil, "steam7"); eq(count("spawn"), 0)
end)
local function cargoScene(proof, account)
    remove(temp .. name(0)); remove(temp .. name(1))
    local ps = player(); local truck = vehicle(12)
    local item = addressed({Net_DeliveryId = 123, Net_CargoKey = str("Toys"), GetFullName = function() return "Cargo_1" end,
        GetAttachParentActor = function() end, K2_GetActorLocation = truck.K2_GetActorLocation})
    local space = obj({Net_Cargos = {item}, Net_DroppedCargos = {}})
    truck.CargoSpaces = {space}; scene(ps, {truck}); boot(); tick(1)
    state.Net_DeliverySystem = obj({Deliveries = {{ID = 123, Server_Cargos = {item}}}})
    state.PlayerArray = {}; tick(1)
    -- The same process, so the cargo is still known; a second account is on file.
    local seq, saved = generation(1)
    write(name(1), file(seq, table.concat(saved["12"], "\t"), row(16, "steam666")))
    space.Net_Cargos = {}; ps = player(); truck.Net_OwnerCharacterId.UniqueNetId = str(account)
    truck.Server_LastPlayerController = proof and ps.pc or nil
    state.PlayerArray = {ps}; tick(40)
end
case("cargo needs the saved account", function()
    cargoScene(true, "steam7"); eq(count("cargo"), 1, "control")
    cargoScene(true, "steam666"); eq(count("cargo"), 0, "wrong account")
    cargoScene(false, "steam7"); eq(count("cargo"), 0, "no proven account")
end)
local function workerScene(live, saved)
    remove(temp .. name(0)); write(name(1), file(1, worker(21, saved), row(16, "steam666"), row(17, "steam7")))
    local ps = player(); local c = company(ps, live, 21); c.Vehicles[1].VehicleState = 1; scene(ps, {}, c); boot(); tick(40)
    if count("worker") == 0 then assert(rows()["w21"], "assignment dropped") end
end
case("handing over to the AI needs the saved account", function()
    workerScene("steam7", ""); eq(count("worker"), 1, "file written before accounts were stored for workers")
    workerScene("steam7", "steam7"); eq(count("worker"), 1, "control")
    workerScene("", "steam7"); eq(count("worker"), 0, "no proven account")
    workerScene("steam666", "steam7"); eq(count("worker"), 0, "wrong account")
end)
case("a proven account does not outlive its controller", function()
    for _, kind in ipairs({"controller", "player state"}) do
        remove(temp .. name(0)); write(name(1), file(1, row(12), row(13)))
        local ps = player(); local truck = driven(ps, 13); scene(ps, {truck}); boot(); tick(8)
        -- The account is proven. A new connection shows the same character without proof.
        local second = player()
        if kind == "controller" then
            ps.pc = second.pc; second.pc.PlayerState = ps; ps.GetPlayerController = function() return second.pc end
        else
            -- The engine reuses the address of the controller for the next player.
            second.pc.GetAddress = ps.pc.GetAddress; truck.Server_LastPlayerController = nil; state.PlayerArray = {second}
        end
        tick(60); eq(count("spawn"), 0, "new " .. kind); eq(ids(), "12 13")
    end
end)
case("a reconnect within one tick starts a new session", function()
    local ps = player(); local truck = vehicle(13); scene(ps, {truck, vehicle(12)}); boot(); tick(20)
    ps = player(); truck.Server_LastPlayerController = ps.pc; scene(ps, {truck}); tick(40)
    eq(count("spawn"), 1, "resume for the new connection"); eq(ids(), "12 13")
end)
case("another account cannot use or overwrite the checkpoint", function()
    local before = file(1, row(12), worker(21, "steam7")); write(name(1), before)
    local ps = player(); local c = company(ps, "steam666", 21, 30); c.Vehicles[1].VehicleState = 1
    scene(ps, {driven(ps, 40, "steam666")}, c); boot(); tick(100); state.PlayerArray = {}; tick(1)
    eq(read(name(1)), before, "slot 1"); eq(read(name(0)), nil, "slot 0")
    eq(count("spawn") + count("worker") + count("hitch"), 0); eq(logged("differs from the one"), 1)
    ps = player(); scene(ps, {driven(ps, 13)}); tick(40); eq(count("spawn"), 1, "the owner is still served")
end)
case("a vehicle naming another account is not recorded", function()
    scene(player(), {vehicle(12), vehicle(13)}); boot(); tick(1)
    state.Vehicles[3] = vehicle(40, "steam666"); tick(30); eq(ids(), "12 13"); eq(logged("names another account"), 1)
end)
case("one character connected twice is neither resumed nor saved", function()
    local before = file(1, row(12), row(13)); write(name(1), before)
    local owner, intruder = player(), player(); local truck = vehicle(13); seat(intruder, truck)
    scene(owner, {truck}); state.PlayerArray = {owner, intruder}; boot(); tick(100)
    eq(read(name(1)), before); eq(read(name(0)), nil); eq(count("spawn"), 0); eq(logged("connected twice"), 1)
    truck.Server_LastPlayerController = owner.pc; state.PlayerArray = {owner}; tick(40); eq(count("spawn"), 1, "after the other left")
end)

-- 6. The slow copy.
case("both slots empty after a crash fall back to the slow copy", function()
    for _, torn in ipairs({"", "v2\t9\ntorn"}) do
        write(name(0), torn); write(name(1), torn); write(name("slow"), file(7, row(12), row(13)))
        local ps = player(); scene(ps, {driven(ps, 13)}); boot(); tick(40)
        eq(count("spawn"), 1); eq(ids(), "12 13"); eq(generation(0), 8, "sequence"); eq(logged("using the slow copy"), 1)
    end
end)
case("a usable slot always wins over the slow copy", function()
    for _, slow in ipairs({file(900, row(15)), "torn", "v3\t1\nfuture\n"}) do
        remove(temp .. name(0)); write(name(1), file(1, row(12), row(13))); write(name("slow"), slow)
        local ps = player(); scene(ps, {driven(ps, 13)}); boot(); tick(40)
        eq(count("spawn"), 1); eq(calls.spawn[1], 12); eq(ids(), "12 13"); tick(700)
        if slow:find("^v3") then eq(read(name("slow")), slow, "unknown version overwritten")
        else assert(read(name("slow")):find("\npersonal\t13\t", 1, true), "slow copy not refreshed") end
    end
end)
case("an unknown slow copy or an unopenable slot blocks the fallback", function()
    write(name("slow"), "v3\t1\nfuture\n"); scene(player(), {vehicle(13)}); boot(); tick(100)
    eq(read(name(0)), nil); eq(read(name(1)), nil); eq(read(name("slow")), "v3\t1\nfuture\n"); eq(logged("files left untouched"), 1)
    state.PlayerArray = {}; tick(1)
    write(name("slow"), file(7, row(12))); write(name(1), file(9, row(11)))
    io.open = function(p, m) if p == temp .. name(1) and m == "rb" then return nil, "denied", 13 end; return open(p, m) end
    scene(player(), {vehicle(13)}); boot(); tick(100); eq(read(name(1)), file(9, row(11))); eq(read(name(0)), nil)
end)
case("the slow copy is staged, delayed and rare", function()
    local staged, promoted = {}, {}
    io.open = function(p, m) if m == "wb" and p == temp .. name("slow.tmp") then staged[#staged+1] = now end; return open(p, m) end
    os.rename = function(a, b)
        if b == temp .. name("slow") then
            promoted[#promoted+1] = now
            assert(generation(0) or generation(1), "slots must be usable while the copy is replaced")
        end
        return rename(a, b)
    end
    scene(player(), {vehicle(13)}); boot()
    local start = now
    for i = 1, 1900 do state.Vehicles[1].x = i; tick(1) end
    eq(#staged, 3, "copies in half an hour"); eq(#promoted, 3)
    assert(promoted[1] - start <= 70, "first copy is late")
    for i = 1, 3 do assert(promoted[i] - staged[i] >= 60, "replaced before the operating system wrote it out") end
    assert(promoted[2] - promoted[1] >= 600 and promoted[3] - promoted[2] >= 600, "too frequent")
    assert(tonumber(read(name("slow")):match("personal\t13\t.-\t%-1\t([%d%.]+)")) > 1200, "content")
end)

-- 7. One vehicle which cannot be attributed.
case("an unreadable vehicle suspends saving only for a while", function()
    local a, b = player(7), player(9)
    scene(a, {vehicle(11), vehicle(12), vehicle(31, "steam9", 9)}); state.PlayerArray = {a, b}; boot(); tick(6)
    local bad, id = state.Vehicles[2], state.Vehicles[2].Net_OwnerCharacterId
    bad.Net_OwnerCharacterId = nil; state.Vehicles[1].x = 5
    for _ = 1, 600 do
        tick(1)
        if logged("WARNING") == 0 then eq(rows()["11"][8], "110.0", "saved from an incomplete list") end
    end
    eq(rows()["11"][8], "5.0", "nobody was saved"); eq(ids(), "11 12", "unreadable vehicle dropped")
    eq(logged("WARNING 1 vehicle"), 1, "one loud line per episode"); assert(#log <= 2, "log lines: " .. #log)
    bad.Net_OwnerCharacterId = id; bad.x = 6; tick(6); eq(rows()["12"][8], "6.0", "recovery")
    state.Vehicles = {state.Vehicles[1]}; tick(12); eq(ids(), "11", "removal works again")
    state.Vehicles[2] = setmetatable({}, {__index = function() error("broken") end}); tick(30); eq(logged("WARNING 1 vehicle"), 2, "next episode")
end)
case("nothing is requested from an index with a gap", function()
    write(name(1), file(1, row(11), row(12)))
    local ps = player(); local broken = vehicle(12); local id = broken.Net_OwnerCharacterId; broken.Net_OwnerCharacterId = nil
    scene(ps, {driven(ps, 13), broken}); boot(); tick(700)
    eq(count("spawn"), 0, "resumed from a partial index"); eq(ids(), "11 12 13", "new vehicle saved beside the kept ones")
    broken.Net_OwnerCharacterId = id; tick(40); eq(count("spawn"), 1); eq(calls.spawn[1], 11)
end)
case("the world is scanned once per tick even while it fails", function()
    local crowd = {}
    for i = 1, 20 do crowd[i] = player(200 + i) end
    local scans = 0
    scene(crowd[1], {}); state.PlayerArray = crowd
    state.Vehicles = {setmetatable({}, {__index = function() scans = scans + 1; error("broken") end})}
    boot(); tick(1); eq(scans, 1)
end)

-- 8. A truck saved with an AI driver and a trailer. The game returns both unhitched.
-- As on the real server the truck has a worker row and a personal row, because the
-- game leaves it owned by the player while the AI drives it.
local oldCargo = "1_old;1@123@Logs@Cargo_1"
local function rig(state0, hired)
    remove(temp .. name(0))
    write(name(1), file(1, row(21), row(25, nil, 21, oldCargo), worker(21)))
    local ps = player(); local c = company(ps, "steam7", 21); local v = c.Vehicles[1]
    local truck, trailer = v.VehicleActor, vehicle(25)
    v.VehicleState = state0; truck.speed = 0
    if not hired then truck.Net_OwnerCompanyGuid = G(0) end
    truck.GetVelocity = function() return {X = truck.speed, Y = 0, Z = 0} end
    ps.onHitch = function(a, b) b.Net_Tractor = a end
    scene(ps, {truck, trailer}, c)
    return ps, truck, trailer, v, c
end
local function link() return rows()["25"][12] end
-- The AI sits in the truck and leaves for good; a hitched trailer goes with it.
local function drive(truck, trailer, seconds)
    for _ = 1, seconds do
        truck.speed, truck.x = 1500, truck.x + 1500
        if trailer.Net_Tractor then trailer.x = truck.x end
        tick()
    end
end
case("the game starts the AI by itself: the trailer is hitched before it leaves", function()
    local _, truck, trailer = rig(2); truck.Net_Seats = {{bHasCharacter = true}}
    boot(); tick(6); drive(truck, trailer, 60)
    eq(count("hitch"), 1); eq(link(), "21"); eq(rows()["25"][8], rows()["21"][8], "the trailer did not leave with the truck")
    eq(count("worker"), 0); eq(logged("restored 2 of 2 vehicles, 1 of 1 AI drivers, hitched 1 of 1 trailers; 0 pending"), 1, table.concat(log, "\n"))
end)
case("the mod hands the truck to the AI only after its trailer is hitched", function()
    local ps, truck, trailer, v = rig(1, true); local hitchedFirst, away
    ps.onHandover = function() hitchedFirst = trailer.Net_Tractor ~= nil; away = true; v.VehicleState = 2 end
    boot(); for _ = 1, 60 do if away then drive(truck, trailer, 1) else tick() end end
    eq(count("worker"), 1); eq(hitchedFirst, true, "handed over without its trailer"); eq(count("hitch"), 1); eq(link(), "21")
    trailer.Net_Tractor = nil; tick(30); eq(count("hitch"), 1); eq(link(), "", "unhitched after the hitch was confirmed")
end)
case("a truck already gone keeps the saved link and cargo, now and at the next login", function()
    local _, truck, trailer = rig(2); truck.Net_Seats = {{bHasCharacter = true}}; truck.x = 90000
    boot(); tick(700)
    eq(count("hitch"), 0, "hitched across the map"); eq(link(), "21", "link erased"); eq(rows()["25"][15], oldCargo, "cargo erased")
    eq(logged("trailer 25 -> truck 21: truck is 898 m away"), 1, table.concat(log, "\n")); eq(logged("fleet resume"), 1, "summary lines")
    boot(); tick(700); eq(link(), "21", "second login"); eq(rows()["25"][15], oldCargo)
    truck.x = trailer.x + 800; boot(); tick(20); eq(count("hitch"), 1, "together again"); eq(link(), "21")
end)
case("a moving AI truck is never hitched", function()
    local _, truck = rig(2); truck.speed = 400; boot(); tick(60); eq(count("hitch"), 0); eq(link(), "21")
    eq(logged("truck is moving"), 1)
end)
case("the game hitching the trailer itself needs no request", function()
    local _, truck, trailer = rig(2); boot(); tick(2); trailer.Net_Tractor = truck; tick(60)
    eq(count("hitch"), 0); eq(link(), "21"); eq(logged("hitched 1 of 1"), 1)
end)
case("the AI waits for a missing trailer only for a while and says so", function()
    local ps, truck, _, v = rig(1, true); state.Vehicles = {truck}; ps.onHandover = function() v.VehicleState = 2 end
    boot(); tick(100); eq(count("worker"), 0, "left without its trailer")
    tick(60); eq(count("worker"), 1); eq(logged("driver 21 starts without trailer 25"), 1); eq(link(), "21")
    tick(100); eq(logged("starts without"), 1); eq(logged("1 of 1 AI drivers, hitched 0 of 1"), 1, table.concat(log, "\n"))
end)
case("an AI truck needs the saved account and a free truck", function()
    local ps, truck, _, _, c = rig(2)
    c.OwnerCharacterId.UniqueNetId, truck.Net_OwnerCharacterId.UniqueNetId = str("steam666"), str("steam666")
    boot(); tick(60); eq(count("hitch"), 0, "wrong account")
    ps, truck = rig(1); seat(ps, truck); truck.Net_Seats = {{bHasCharacter = true}}
    boot(); tick(60); eq(count("hitch"), 0, "driven by the player"); eq(link(), "21")
end)
case("the player ends a saved hitch by leaving the trailer or using the truck", function()
    for _, how in ipairs({"driven away", "hitched and unhitched", "another trailer"}) do
        local ps, truck, trailer = rig(2); truck.x = 90000; boot(); tick(60); eq(link(), "21")
        if how == "driven away" then seat(ps, truck)
        elseif how == "another trailer" then state.Vehicles[3] = vehicle(26); state.Vehicles[3].Net_Tractor = truck
        else trailer.Net_Tractor = truck; tick(6); eq(link(), "21"); trailer.Net_Tractor = nil end
        tick(6); eq(link(), "", how); eq(rows()["25"][15], "", how .. " cargo"); eq(count("hitch"), 0)
    end
end)
case("cargo which returned and was unloaded is not kept", function()
    local _, truck, trailer = rig(2); truck.x = 90000
    local item = addressed({Net_DeliveryId = 9, Net_CargoKey = str("Logs"), GetFullName = function() return "Cargo_9" end})
    local space = obj({Net_Cargos = {item}, Net_DroppedCargos = {}}); trailer.CargoSpaces = {space}
    boot(); tick(20); assert(rows()["25"][15]:find("Cargo_9", 1, true)); space.Net_Cargos = {}; tick(6)
    eq(rows()["25"][15], ""); eq(link(), "21")
end)

if #failures > 0 then error(#failures .. " of " .. total .. " cases failed:\n" .. table.concat(failures, "\n"), 0) end
print("checkpoint recovery: " .. total .. " cases passed")
