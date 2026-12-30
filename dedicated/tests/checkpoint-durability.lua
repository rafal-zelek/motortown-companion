-- Fleet safety without any process around the game: periodic saves, hard kills,
-- unreadable files, contained failures and accounts that cannot be proven.
-- Run from dedicated with Lua 5.4 and a fresh temp directory argument.
package.path = "mod/CompanionServer/Scripts/?.lua;" .. package.path
local temp = assert(arg[1]) .. "/"
local open, remove = io.open, os.remove
local function eq(a, b, why) if a ~= b then error((why or "") .. ": " .. tostring(a) .. " ~= " .. tostring(b), 2) end end
local writes, failWrite = 0, nil
io.open = function(p, m)
    if m == "wb" then
        if failWrite and p:find(failWrite, 1, true) then return nil, "disk full", 28 end
        -- The slow copy has its own cadence, tested in checkpoint-recovery.lua.
        if not p:find("-slow.tmp", 1, true) then writes = writes + 1 end
    end
    return open(p, m)
end
local now = 5000
os.time = function() return now end

local function read(name) local f = open(temp .. name, "rb"); if not f then return end; local d = f:read("a"); f:close(); return d end
local function write(name, data) local f = assert(open(temp .. name, "wb")); f:write(data); f:close() end

-- Declared setting: exercise the bounds and default written in creator-release.toml.
local toml = assert(open("../creator-release.toml", "r")):read("a")
local default, min, max = toml:match('%[mods%.config%.resume%]%s*checkpoint_interval = { type = "integer", default = (%d+), min = (%d+), max = (%d+) }')
default, min, max = tonumber(default), tonumber(min), tonumber(max)
local function configure(interval)
    mtmod_context = {features = {resume = true}, config = {resume = {checkpoint_interval = interval}}, data_root = arg[1]}
    package.loaded.Checkpoint = nil
    return pcall(require, "Checkpoint")
end
for _, ok in ipairs({min, default, max}) do assert(configure(ok), "declared interval refused: " .. ok) end
for _, bad in ipairs({min - 1, max + 1, 7.5, 0/0, "5", true}) do assert(not configure(bad), "accepted interval " .. tostring(bad)) end
assert(not configure(nil), "accepted a missing interval")

-- Minimal world.
local G = function(n) return {A = n, B = 0, C = 0, D = 0} end
local hex = function(n) return string.format("%08X000000000000000000000000", n) end
local obj = function(v) v.IsValid = function() return true end; return v end
local str = function(v) return {ToString = function() return v end} end
local address = 1000
local function addressed(v) address = address + 1; local mine = address; v.GetAddress = function() return mine end; return obj(v) end
local class = obj({GetFName = function() return str("CaravanTrailer_C") end})
local function vehicle(id, owner, account)
    local v = addressed({Net_VehicleId = id, Net_OwnerCompanyGuid = G(0), CargoSpaces = {}, Net_Seats = {}, x = 50,
        Net_OwnerCharacterId = {CharacterGuid = G(owner), UniqueNetId = str(account)}, GetClass = function() return class end})
    v.K2_GetActorLocation = function() return {X = v.x, Y = 20, Z = 15} end
    v.K2_GetActorRotation = function() return {Pitch = 0, Yaw = 88, Roll = 0} end
    return v
end
local state = obj({PlayerArray = {}, Vehicles = {}, Net_CompanySystem = obj({Server_Companies = {}})})
function FindFirstOf() return state end
function StaticFindObject() return {GetWorldOriginLocation = function() return {X = 0, Y = 0, Z = 0} end} end
local spawned
-- Counted, not raised: the module contains errors, so a raise would go unnoticed.
local unproven = 0
local function forbidden() unproven = unproven + 1 end
local function player(id)
    local ps = addressed({CharacterGuid = G(id), Character = obj({})})
    local pc = addressed({PlayerState = ps})
    pc.ClientSpawnVehicle = function(_, vehicleId, pos, _, _, who)
        spawned[#spawned+1] = {player = id, vehicle = vehicleId, x = pos.X, account = who.UniqueNetId}
    end
    pc.ServerAttachTrailer = forbidden
    pc.ServerLoadCargo = forbidden
    pc.ServerHandoverToCompanyAI = forbidden
    ps.GetPlayerController = function() return pc end
    ps.pc = pc
    return ps
end
local log, tick, loop, hook
RegisterHook = function(_, fn) hook = fn end
LoopInGameThreadWithDelay = function(delay, fn) eq(delay, 1000, "tick period"); loop = fn end
-- A new process: nothing survives except the files.
local function boot(interval)
    log, spawned = {}, {}
    assert(configure(interval or 5))
    require("Checkpoint").start(function(m) log[#log+1] = m end)
    tick = function(seconds) for _ = 1, seconds or 1 do now = now + 1; loop() end end
end
local function newWorld(id, players, vehicles) state.Net_WorldGuid = G(id); state.PlayerArray = players; state.Vehicles = vehicles end
local function stored(world, owner)
    package.loaded.CheckpointStore = nil
    return (require("CheckpointStore")(temp, hex(world), hex(owner)))
end
local function files(world, owner) local p = "fleet-" .. hex(world) .. "-" .. hex(owner) .. "-"; return p .. "0", p .. "1" end
local function logged(text) local n = 0; for _, m in ipairs(log) do if m:find(text, 1, true) then n = n + 1 end end; return n end

-- Periodic save, no rewrite while unchanged, bounded frequency while driving.
boot()
local a, camper = player(7), vehicle(12, 7, "steam7")
newWorld(1, {a}, {camper})
writes = 0; tick(1); eq(writes, 1, "first sample"); eq(#stored(1, 7), 1)
tick(60); eq(writes, 1, "parked fleet was rewritten")
state.Vehicles = {vehicle(14, 7, "steam7"), camper}; tick(5); eq(writes, 2)
state.Vehicles = {camper, state.Vehicles[1]}; tick(10); eq(writes, 2, "enumeration order caused a write")
state.Vehicles = {camper}; tick(5); writes = 0
for i = 1, 20 do camper.x = 50 + i * 100; tick(1) end
eq(writes, 4, "a moving vehicle must be saved once per interval")
eq(tonumber(stored(1, 7)[1][8]), camper.x, "last periodic position")
eq(#log, 0, "healthy run logged " .. tostring(log[1]))
-- The configured interval is the one in force.
boot(30); newWorld(2, {a}, {camper}); writes = 0
for i = 1, 61 do camper.x = i * 100; tick(1) end
eq(writes, 3, "thirty second interval")

-- Hard kill: no logout tick, no shutdown request. Resume from the last periodic save.
camper.x = 4200
boot(); newWorld(3, {a}, {camper}); tick(6)
camper.x = 9900; tick(1)
boot()
local truck = vehicle(13, 7, "steam7")
truck.Server_LastPlayerController = a.pc
state.Vehicles = {truck}
tick(20)
eq(#spawned, 1, "restore after hard kill"); eq(spawned[1].vehicle, 12); eq(spawned[1].x, 4200); eq(spawned[1].account, "steam7")
eq(#stored(3, 7), 2, "unresolved vehicle left the checkpoint")

-- The account is captured while the player drives and kept once on foot.
boot(); newWorld(3, {player(7)}, {vehicle(13, 7, "steam7")})
local driver = state.PlayerArray[1]
driver.Character.Net_Seat = obj({GetOwner = function() return state.Vehicles[1] end})
tick(20); eq(#spawned, 0, "spawned while seated")
driver.Character.Net_Seat = nil; state.Vehicles = {}
tick(15); eq(#spawned, 1, "account captured while driving was lost")
-- Vehicle 13 was here during this login: it left through play and is not requested again.
eq(spawned[1].vehicle, 12)

-- Migration: bytes written by the writer of the former fleet-checkpoints/ layout
-- (a6cd471), moved unchanged into the data directory, are resumed.
write((select(2, files(11, 7))), "v2\t1\npersonal\t12\tCaravanTrailer_C\t\t\t\t-1\t4200\t20\t15\t0,88,0\t\t"
    .. hex(7) .. "\tsteam7\nend\t1\t1\n")
local used = vehicle(13, 7, "steam7")
local returning = player(7)
used.Server_LastPlayerController = returning.pc
boot(); newWorld(11, {returning}, {used}); tick(20)
eq(#spawned, 1, "migrated checkpoint"); eq(spawned[1].vehicle, 12); eq(spawned[1].x, 4200); eq(spawned[1].account, "steam7")
eq(#log, 0, "migrated checkpoint logged " .. tostring(log[1]))

-- No proof of the account: nothing is requested and the fleet stays saved.
local function refused(why, players, vehicles)
    boot(); newWorld(4, {a}, {vehicle(12, 7, "steam7"), vehicle(13, 7, "steam7")}); tick(1)
    boot(); state.PlayerArray, state.Vehicles = players, vehicles; tick(90)
    eq(#spawned, 0, why)
    local kept = {}
    for _, row in ipairs(stored(4, 7)) do if row[14] == "steam7" then kept[row[2]] = true end end
    assert(kept["12"], why .. ": saved vehicle was dropped")
end
refused("no evidence", {a}, {})
refused("vehicle not used by this controller", {a}, {vehicle(13, 7, "steam7")})
local other = player(9)
local borrowed = vehicle(13, 7, "steam7"); borrowed.Server_LastPlayerController = other.pc
refused("vehicle used by somebody else", {a, other}, {borrowed})
local impostor = vehicle(20, 7, "steam666"); impostor.Server_LastPlayerController = a.pc
refused("same character on another account", {a}, {impostor})
local mine, foreign = vehicle(13, 7, "steam7"), vehicle(20, 7, "steam666")
mine.Server_LastPlayerController = a.pc
refused("contradicting accounts", {a}, {mine, foreign})
local unnamed = vehicle(13, 7, ""); unnamed.Server_LastPlayerController = a.pc
refused("empty account", {a}, {unnamed})
local broken = vehicle(13, 7, "steam7"); broken.Server_LastPlayerController = a.pc
broken.Net_OwnerCharacterId.UniqueNetId = {ToString = function() error("unreadable account") end}
refused("unreadable account", {a}, {broken})
assert(logged("unreadable account") == 1, "repeated or missing failure log")
-- A contradiction seen once is not forgotten when the evidence disappears.
boot(); newWorld(4, {a}, {mine, foreign}); tick(5); state.Vehicles = {mine}; tick(60)
eq(#spawned, 0, "contradiction was forgotten")
-- Nor does an unproven account hitch: both vehicles are back but unhitched.
local tractor, trailer = vehicle(31, 7, "steam7"), vehicle(32, 7, "steam7")
trailer.Net_Tractor = tractor
boot(); newWorld(5, {a}, {tractor, trailer}); tick(1)
trailer.Net_Tractor = nil; boot(); tick(60)
eq(unproven, 0, "hitched without a proven account")

-- One player's failure is logged once and does not affect anybody else.
local b, c = player(8), player(9)
local bad = vehicle(41, 8, "steam8")
bad.K2_GetActorLocation = function() error("broken actor") end
boot(); newWorld(6, {b, c}, {bad, vehicle(42, 9, "steam9")}); tick(40)
eq(#stored(6, 9), 1, "healthy player was not saved"); eq(#stored(6, 8), 0)
eq(logged("broken actor"), 1, "failure log count")
local broke = player(8); broke.GetPlayerController = function() error("no controller") end
write((select(2, files(7, 8))), "v2\t1\npersonal\t12\tCaravanTrailer_C\t\t\t\t-1\t1.123456\t2\t3\t0,0,0\t\t" .. hex(8) .. "\tsteam8\nend\t1\t1\n")
boot(); newWorld(7, {broke, c}, {vehicle(42, 9, "steam9")}); tick(40)
eq(#stored(7, 9), 1); eq(#stored(7, 8), 1, "failing player lost the saved fleet"); eq(logged("no controller"), 1)
-- Failure to write is contained as well, and retried even if nothing moves.
boot(); failWrite = hex(8); newWorld(18, {player(8), c}, {vehicle(41, 8, "steam8"), vehicle(42, 9, "steam9")}); tick(20)
eq(#stored(18, 9), 1); eq(logged("disk full"), 1)
failWrite = nil; tick(6); eq(#stored(18, 8), 1, "failed write was not retried")

-- At most ceil(players / interval) samples in a tick, everyone within the interval.
local crowd, fleet = {}, {}
for i = 1, 12 do crowd[i] = player(100 + i); fleet[i] = vehicle(100 + i, 100 + i, "steam" .. i) end
boot(); newWorld(9, crowd, fleet); writes = 0
for t = 1, 20 do
    local before = writes
    for _, v in ipairs(fleet) do v.x = t end
    tick(1); assert(writes - before <= 3, "too many writes in one tick")
end
for i = 1, 12 do assert(tonumber(stored(9, 100 + i)[1][8]) >= 15, "player " .. i .. " was starved") end

-- Interrupted between the temporary file and the rename, at either step.
local store = require("CheckpointStore")
local function row(model) return {"personal", "12", model, "", "", "", "-1", "1", "2", "3", "0,0,0", "", "o", "steam7", ""} end
local function openStore() return store(temp, "crash", "o") end
local _, save = openStore()
save({row("One")}); save({row("Two")}); eq(openStore()[1][3], "Two")
for _, step in ipairs({"remove", "rename"}) do
    local original = os[step]
    os[step] = function() error("killed") end
    local _, dying = openStore()
    assert(not pcall(dying, {row("Three")}))
    os[step] = original
    assert(read("fleet-crash-o-1.tmp"), "the temporary file should be complete at this point")
    local rows, _, problem = openStore()
    eq(rows[1][3], "Two", "previous generation after a kill before " .. step); eq(problem, nil)
end
_, save = openStore(); assert(save({row("Three")})); eq(openStore()[1][3], "Three"); eq(save({row("Three")}), false)
-- A truncated temporary file is never considered.
write("fleet-crash-o-0.tmp", "v2\t9\npers"); eq(openStore()[1][3], "Three")

-- Absent is a fresh start; one bad slot falls back; no usable slot is left alone.
local rows, _, problem = store(temp, "none", "o"); eq(#rows, 0); eq(problem, nil)
local slot0, slot1 = files(10, 7)
local good = "v2\t1\npersonal\t12\tCaravanTrailer_C\t\t\t\t-1\t123.4567890123\t2\t3\t0,88.123456,0\t\t" .. hex(7) .. "\tsteam7\nend\t1\t1\n"
write(slot1, good); write(slot0, "v2\t2\npersonal\t12\tCarav")
boot(); newWorld(10, {a}, {mine}); tick(20)
eq(#spawned, 1, "good generation beside a corrupt one"); eq(spawned[1].x, 123.4567890123, "existing v2 file")
eq(logged("one unreadable generation"), 1)
for label, content in pairs({
    unsupported = {"v3\t8\nfuture\nend\t8\t1\n", "v3\t9\nfuture\nend\t9\t1\n"}, corrupt = {"v2\t2\ntorn", "\0\0\0\0"},
    empty = {"", ""}, single = {nil, "v2\t1\ntorn"}, downgraded = {"v3\t2\nfuture\nend\t2\t1\n", good},
}) do
    remove(temp .. slot0); remove(temp .. slot1); remove(temp .. slot0 .. ".tmp"); remove(temp .. slot1 .. ".tmp")
    if content[1] then write(slot0, content[1]) end
    write(slot1, content[2])
    boot(); newWorld(10, {a, c}, {mine, vehicle(42, 9, "steam9")})
    for i = 1, 40 do mine.x = i; tick(1) end
    hook(nil, {get = function() return a end})
    state.PlayerArray = {c}; tick(2) -- log out
    eq(read(slot0), content[1], label .. " slot 0"); eq(read(slot1), content[2], label .. " slot 1")
    assert(not read(slot0 .. ".tmp") and not read(slot1 .. ".tmp"), label .. " left a temporary file")
    eq(#spawned, 0, label .. " resumed"); eq(logged("files left untouched"), 1, label .. " log")
    eq(#stored(10, 9), 1, label .. " blocked another player")
end

eq(unproven, 0, "hitch, cargo or AI request without a proven account")

-- Only the resolved feature enables the module; the environment does not.
local starts = 0
LoopInGameThreadWithDelay = function() end
package.preload.Telemetry = function() return {start = function() end} end
package.preload.Drivers = function() return function() end end
package.loaded.Checkpoint = {start = function() starts = starts + 1 end}
os.getenv = function() return "1" end
io.open = function() return open(temp .. "probe.log", "a") end
local say = print
print = function() end
local function main(context) mtmod_context = context; dofile("mod/CompanionServer/Scripts/main.lua"); return starts end
local function settings(resume) return {features = {resume = resume}, config = {}, data_root = arg[1]} end
assert(not pcall(main, nil)); eq(starts, 0, "environment enabled resume"); eq(main(settings(false)), 0)
eq(main(settings(true)), 1)
say("checkpoint durability, isolation, refusal and account tests passed")
