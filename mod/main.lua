local config = {
    world = "/Game/Maps/Jeju/", minX = -1280000, maxX = 920000,
    minY = -320000, maxY = 1880000, maxAltitude = 100000,
    tickMs = 100, maxNodes = 50000, batchSize = 384,
    markerToleranceCm = 5, stableSamples = 4, commandAgeSec = 3, confirmSec = 6,
}

-- The version in creator-release.toml; mod/tests/offline.py compares them.
local modVersion = "1.1.0"
-- Version of the files that Companion and this mod exchange in the data folder.
-- Raise it when their names or content change; Companion refuses a mod older
-- than minGPSProtocol in cmd/companion/gpsmod.go.
local protocol = 1

-- MotorTown Mod Federation loads this file and supplies the paths. Everything
-- written here goes to the data folder, which Companion reads.
local root = mtmod_context.data_root.."/"
local dll = assert(mtmod_context.native_path, "MTNav.dll is not declared")

local function read(name)
    local f = io.open(root..name, "rb")
    if not f then return "" end
    local s = f:read(160) or ""
    f:close()
    return s
end

local function write(name, data)
    local f = assert(io.open(root..name,"wb"))
    local ok, err = f:write(data)
    local closed, closeErr = f:close()
    assert(ok,err)
    assert(closed,closeErr)
end

-- What MTNav.dll says about the game: its Steam build ("unknown-<PE timestamp>"
-- for one the mod was not tested on), and why it cannot work there, if it
-- cannot: "pattern-miss-<function>" when a game function is not found.
local function readGameBuild()
    os.remove(root.."native.result")
    assert(package.loadlib(dll, "mt_build"))()
    local build, state = read("native.result"):match("^build ([%w%-]+) ([%w%-]+)$")
    assert(build, "Missing native result")
    return build, state ~= "ok" and state or nil
end

-- Offset of a reflected field of an object, 0 if the game does not tell:
-- MTNav.dll then uses the offset of the builds it was tested on. UE4SS hands
-- out an empty property for an unknown name; its full name is nil.
local function offset(object, name)
    local ok, value = pcall(function()
        if not object or not object:IsValid() then return 0 end
        local property = object:Reflection():GetProperty(name)
        if not property:GetFullName() then return 0 end
        return property:GetOffset_Internal()
    end)
    return ok and math.type(value) == "integer" and value > 0 and value or 0
end

local snapshot, place, layout
local function invoke(pc, id, x, y, z)
    if not snapshot or not place then
        snapshot = assert(package.loadlib(dll, "mt_snapshot"))
        place = assert(package.loadlib(dll, "mt_place"))
    end
    local offsets = layout
    if not offsets then
        local state, navigation = offset(pc, "PlayerState"), offset(pc, "Navigation")
        local marker = offset(pc.PlayerState, "CustomDestinationAbsoluteLocation")
        offsets = string.format("%d %d %d", state, navigation, marker)
        -- Kept once all three are known: they do not change while the game runs.
        if state > 0 and navigation > 0 and marker > 0 then layout = offsets end
    end
    write("native.args", string.format("%s %d %d %d %d %d %s", id,
          pc.Navigation:GetAddress(), pc:GetAddress(), x, y, z, offsets))
    os.remove(root.."native.result")
    if id == "snapshot" then snapshot() else place() end
    local result = read("native.result")
    assert(result:sub(1,#id+1) == id.." ", "Missing native result")
    return result:sub(#id+2)
end

local function valid(obj)
    return obj and obj:IsValid()
end

-- The host gives each mod its own modules only, so UE4SS's shared UEHelpers
-- cannot be required.
local function localController()
    for _, pc in ipairs(FindAllOf("PlayerController") or {}) do
        if valid(pc) and pc:IsLocalController() then return pc end
    end
end

-- Only request Slate gamepad focus while Companion owns the foreground.
-- A stale heartbeat cannot keep the setting changed after a launcher crash.
local focusName = "Slate.RequireFocusForGamepadInput"
local changed, lastRequest, checkAt, reportAt, reported
local function checkFocus(requested)
    if not requested and not changed then return "idle" end
    local pc = localController()
    local sys = StaticFindObject("/Script/Engine.Default__KismetSystemLibrary")
    if not pc or not valid(sys) then return "waiting" end
    local enabled = sys:GetConsoleVariableBoolValue(focusName)
    if type(enabled) ~= "boolean" then return "unconfirmed" end
    if enabled ~= requested then
        if requested then changed = true end
        sys:ExecuteConsoleCommand(pc, focusName..(requested and " 1" or " 0"), pc)
        if sys:GetConsoleVariableBoolValue(focusName) ~= requested then return "unconfirmed" end
    end
    if not requested then changed = false end
    return requested and "enabled" or "idle"
end

local function updateFocus(now)
    local stamp = tonumber(read("pad.focus"))
    local requested = stamp ~= nil and now >= stamp and now - stamp < 2
    if requested ~= lastRequest or not checkAt or now >= checkAt then
        lastRequest, checkAt = requested, now + 1
        local ok, status = pcall(checkFocus,requested)
        if not ok then status = "error" end
        if status ~= reported or not reportAt or now >= reportAt then
            write("gamepad.live",status.." "..now)
            reported, reportAt = status, now + 2
        end
    end
end

local function session()
    local pc = localController()
    if not pc or not valid(pc.Navigation) or not valid(pc.PlayerState) then return end
    if not pc.Navigation:GetFullName():find(config.world,1,true) then return end
    local world = pc:GetWorld()
    if not valid(world) then return end
    local gs = world.GameState
    if valid(gs) then return pc, gs end
end

-- Cache plain numbers and strings only. Every callback reacquires UE objects.
local graph = {}
local function number(n)
    assert(n == n and math.abs(n)<math.huge, "Non-finite graph value")
    return n
end

local function exportGraph(gs)
    if not valid(gs.Navigation) then return end
    local nav = gs.Navigation
    local nodes = nav.GraphData.Nodes
    local count, address = #nodes, nav:GetAddress()
    if count<2 or count>config.maxNodes then return end
    if graph.address ~= address or graph.count ~= count then
        graph = {address=address, count=count, next=1}
    end
    if graph.next>count then return end
    local rows = {}
    local stop = math.min(count,graph.next+config.batchSize-1)
    for i=graph.next,stop do
        local n = nodes[i]
        local edges = {}
        local v = n.AbsoluteLocation
        for j=1,#n.Edges do
            local e = n.Edges[j]
            edges[j] = string.format("[%d,%.8g,%.8g,%d]",
                e.NodeIndex,number(e.Cost),number(e.Distance),e.Flags)
        end
        rows[#rows+1] = string.format(
            '{"id":%d,"xyz":[%.6f,%.6f,%.6f],"lane":%d,"cross":%d,"speed":%.8g,"flags":%d,"edges":[%s]}',
            n.NodeIndex,number(v.X),number(v.Y),number(v.Z),n.Lane,n.CrossroadId,
            number(n.SpeedLimit),n.Flags,table.concat(edges,","))
    end
    local prefix = graph.next==1 and string.format('{"count":%d,"nodes":[',count) or ","
    local data = prefix..table.concat(rows,",")..(stop==count and "]}" or "")
    local tmp = root.."graph.tmp"
    local f = assert(io.open(tmp,graph.next==1 and "wb" or "ab"))
    local ok, err = f:write(data)
    local closed, closeErr = f:close()
    assert(ok,err)
    assert(closed,closeErr)
    if stop==count then
        os.remove(root.."graph.json")
        assert(os.rename(tmp,root.."graph.json"))
    end
    graph.next = stop+1
end

local last, pending, owner
local function report(id, status)
    write("waypoint.ack",id.." "..status)
end

local function command(pc, now)
    if pending then
        local v = pc.PlayerState.CustomDestinationAbsoluteLocation
        if (v.X-pending.x)^2+(v.Y-pending.y)^2 < config.markerToleranceCm^2 then
            pending.matches = pending.matches+1
        else
            pending.matches = 0
        end
        if pending.matches>=config.stableSamples then
            report(pending.id,"confirmed")
            pending=nil
        elseif now-pending.time>config.confirmSec then
            report(pending.id,"unchanged")
            pending=nil
        end
    end
    local line = read("waypoint.in")
    if line=="" then return end
    if not os.remove(root.."waypoint.in") then return end
    local id,t,x,y,z = line:match("^(ce01[0-9a-f]+) (%d+) (%-?%d+) (%-?%d+) (%-?%d+)%s*$")
    if not id or #id~=32 or id==last then return end
    last=id
    x,y,z = tonumber(x),tonumber(y),tonumber(z)
    if pending or math.abs(now-tonumber(t))>config.commandAgeSec or not valid(pc.Pawn) or
       x < config.minX or x >= config.maxX or y < config.minY or y >= config.maxY or
       math.abs(z) > config.maxAltitude then
        report(id,"failed")
        return
    end
    local result = invoke(pc,id,x,y,z)
    if result~="accepted" then
        report(id,"failed")
        return
    end
    report(id,"called")
    pending={id=id,x=x,y=y,time=now,matches=0}
end

-- status.json tells Companion every second that the mod runs, and why it cannot
-- set a waypoint: "no-session" outside of the map, or what MTNav.dll reported
-- ("pattern-miss-<function>": this build of the game changed that function).
local gameBuild, buildProblem, lastReason, beat
local function heartbeat(reason,now)
    reason = reason:gsub("[^%w%-]","-"):sub(1,60)
    if reason==lastReason and beat==now then return end
    write("status.json",string.format(
        '{"protocol":%d,"modVersion":"%s","gameBuild":"%s","state":"%s","reason":"%s"}',
        protocol,modVersion,gameBuild or "",reason=="" and "ready" or "notReady",reason))
    lastReason,beat=reason,now
end

local snapshotAt, snapshotState
local function tick()
    local now = os.time()
    pcall(updateFocus, now)
    if not gameBuild then gameBuild,buildProblem=readGameBuild() end
    local pc, gs = session()
    local address = pc and pc.Navigation:GetAddress()
    if owner~=address then
        graph,pending,owner={},nil,address
        snapshotAt,snapshotState=nil,nil
        os.remove(root.."waypoint.in")
    end
    -- Route export is diagnostic. The placement call validates the live view itself.
    if pc and snapshotAt~=now then
        snapshotState=invoke(pc,"snapshot",0,0,0)
        snapshotAt=now
    end
    local ready = pc and snapshotState=="ready"
    heartbeat(buildProblem or ready and "" or pc and snapshotState or "no-session",now)
    if not ready then return end
    command(pc,now)
    local ok = pcall(exportGraph,gs)
    if not ok then
        graph={}
    end
end

os.remove(root.."gamepad.live")
local complained
LoopInGameThreadWithDelay(config.tickMs,function()
    local ok, problem = pcall(tick)
    if not ok then
        -- Once: this runs ten times a second.
        if not complained then
            complained = true
            print("[gps-integration] "..tostring(problem).."\n")
        end
        pcall(heartbeat,"error",os.time())
    end
    return false
end)
