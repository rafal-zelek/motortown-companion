local store = require("CheckpointStore")
local context, root = require("Context")()
local base = root .. "/"
-- Seconds between samples of one player's fleet. Unchanged fleets are not rewritten.
local interval = context.config.resume.checkpoint_interval
assert(type(interval) == "number" and interval >= 5 and interval <= 300 and interval == math.floor(interval),
    "checkpoint_interval must be a whole number between 5 and 300")
local sessions = {}
local world
local function valid(obj) return obj and obj:IsValid() end
local function yes(v) return v == true or v == 1 end
local function guid(g)
    if not g or (g.A == 0 and g.B == 0 and g.C == 0 and g.D == 0) then return "" end
    return string.format("%08X%08X%08X%08X",g.A & 0xffffffff,g.B & 0xffffffff,g.C & 0xffffffff,g.D & 0xffffffff)
end
local function encode(v)
    return tostring(v):gsub("([^%w_%.%-])", function(c) return string.format("%%%02X",c:byte()) end)
end
local function signature(route,truck)
    local fields = {encode(route.RouteName:ToString())}
    local points = truck and route.DeliveryPoints or route.Points
    for i=1,#points do
        local p=points[i]
        fields[#fields+1]=guid(p.PointGuid)..":"..p.RouteFlags
        if truck then
            local function list(array,convert)
                local values={}
                for j=1,#array do values[#values+1]=convert(array[j]) end
                return table.concat(values,",")
            end
            local function name(v) return encode(v:ToString()) end
            fields[#fields+1]=table.concat({yes(p.bDisableLoading) and 1 or 0,yes(p.bDisableUnloading) and 1 or 0,
                guid(p.LoadDestinationGuid),list(p.LoadCargoKeys,name),list(p.UnloadCargoKeys,name),
                list(p.ExcludedLoadCargoKeys,name),list(p.ExcludedLoadDestinationGuids,guid)},":")
        end
    end
    return table.concat(fields,";")
end
local function routeFor(v,company)
    local id = guid(v.Setting.RouteGuid)
    if id == "" then return end
    for _,kind in ipairs({"TruckRoutes","BusRoutes"}) do
        local routes = company[kind]
        for i=1,#routes do
            if guid(routes[i].Guid)==id then return id,signature(routes[i],kind=="TruckRoutes") end
        end
    end
end
local function companyFor(state,owner)
    local companies=state.Net_CompanySystem.Server_Companies
    for i=1,#companies do
        local c=companies[i]
        if not yes(c.bIsCorporation) and not yes(c.bDeactivated) and guid(c.OwnerCharacterId.CharacterGuid)==owner
            and valid(c.OwnerPC) and valid(c.OwnerPC.PlayerState)
            and guid(c.OwnerPC.PlayerState.CharacterGuid)==owner
            and guid(c.OwnerPC.PlayerState.OwnCompanyGuid)==guid(c.Guid) then return c end
    end
end
local function mounted(actor)
    for i=1,#actor.Net_Seats do if yes(actor.Net_Seats[i].bHasCharacter) then return true end end
    return false
end
local function seated(ps)
    return valid(ps.Character) and valid(ps.Character.Net_Seat)
end

-- Only recover an original delivery actor which is still loose beside this rig.
-- The session stamp prevents an actor name being reused after a process restart.
local cargoSession=tostring(os.time()).."_"..tostring({}):gsub("%W","")
local function manifest(vehicle)
    local items={}
    for i=1,#vehicle.CargoSpaces do
        local space=vehicle.CargoSpaces[i]
        if valid(space) then
            local seen={}
            for _,list in ipairs({space.Net_Cargos,space.Net_DroppedCargos}) do
                for j=1,#list do
                    local cargo=list[j]
                    if valid(cargo) and not seen[cargo:GetAddress()] and cargo.Net_DeliveryId>0 then
                        seen[cargo:GetAddress()]=true
                        items[#items+1]=table.concat({i,cargo.Net_DeliveryId,encode(cargo.Net_CargoKey:ToString()),
                            encode(cargo:GetFullName())},"@")
                    end
                end
            end
        end
    end
    table.sort(items)
    return #items>0 and cargoSession..";"..table.concat(items,";") or ""
end

local function recoverCargo(state,pc,actor,saved,sent)
    if not saved or saved:match("^([^;]+)")~=cargoSession then return false end
    local expected={}
    for slot,order,sku,name in saved:gmatch(";(%d+)@(%d+)@([^@;]+)@([^@;]+)") do
        expected[name]={slot=tonumber(slot),order=tonumber(order),sku=sku}
    end
    local delivery=state.Net_DeliverySystem
    if not valid(delivery) then return false end
    local pos=actor:K2_GetActorLocation()
    for i=1,#delivery.Deliveries do
        local job=delivery.Deliveries[i]
        for j=1,#(job.Server_Cargos or {}) do
            local cargo=job.Server_Cargos[j]
            if valid(cargo) then
                local name=encode(cargo:GetFullName())
                local item=expected[name]
                if item and item.order==job.ID and item.order==cargo.Net_DeliveryId and item.sku==encode(cargo.Net_CargoKey:ToString())
                    and not sent[name] and not valid(cargo.Net_CarrierComponent) and not valid(cargo.Net_DroppedCargoSpace)
                    and not valid(cargo:GetAttachParentActor()) and not valid(cargo.Net_MovementOwnerPC)
                    and (not valid(cargo.Net_LastValidCarrierVehicle) or cargo.Net_LastValidCarrierVehicle:GetAddress()==actor:GetAddress()) then
                    local space=actor.CargoSpaces[item.slot]
                    local q=cargo:K2_GetActorLocation()
                    if valid(space) and (pos.X-q.X)^2+(pos.Y-q.Y)^2+(pos.Z-q.Z)^2<=2000^2 then
                        sent[name]=true
                        pc:ServerLoadCargo(cargo,space,true)
                        return true
                    end
                end
            end
        end
    end
    return false
end

-- Millimetre and 0.01 degree precision: a parked vehicle compares equal.
local function collect(owned,owner,c,origin)
    local rows={}
    local function add(kind,a,model,company,route,stamp,index)
        if a.Net_VehicleId <= 0 then return end
        local p,r=a:K2_GetActorLocation(),a:K2_GetActorRotation()
        local tractor=a.Net_Tractor
        rows[#rows+1]={kind,tostring(a.Net_VehicleId),model,company,route,stamp,tostring(index),
            string.format("%.1f",p.X+origin.X),string.format("%.1f",p.Y+origin.Y),string.format("%.1f",p.Z+origin.Z),
            string.format("%.2f,%.2f,%.2f",r.Pitch,r.Yaw,r.Roll),
            valid(tractor) and tostring(tractor.Net_VehicleId) or "",owner,kind=="personal" and a.Net_OwnerCharacterId.UniqueNetId:ToString() or "",
            kind=="personal" and manifest(a) or ""}
    end
    for _,a in ipairs(owned) do
        if guid(a.Net_OwnerCompanyGuid)=="" then
            add("personal",a,a:GetClass():GetFName():ToString(),"","","",-1)
        end
    end
    if c then for i=1,#c.Vehicles do
        local v=c.Vehicles[i]
        if v.VehicleState==2 and valid(v.VehicleActor) then
            local route,stamp=routeFor(v,c)
            if route then add("worker",v.VehicleActor,v.VehicleKey:ToString(),guid(c.Guid),route,stamp,v.RoutePointIndex) end
        end
    end end
    return rows
end
-- Which platform account is behind this live controller? The game exposes it to
-- Lua only inside FMTCharacterId, so read it from the player's own company or
-- from a vehicle the game stamped with this character and which this controller
-- is using. Every stamp for the character must name the same account. Returns nil
-- when that cannot be shown; callers must then resume nothing for the player.
local function liveIdentity(ps,pc,owner,c,owned)
    local account,bound
    local function same(other) return valid(other) and other:GetAddress()==pc:GetAddress() end
    local function observe(id,attached)
        local value=id.UniqueNetId:ToString()
        if value=="" then return true end
        if not value:match("^[^%s%c]+$") or (account and account~=value) then return false end
        account=value
        bound=bound or attached
        return true
    end
    if c and not observe(c.OwnerCharacterId,same(c.OwnerPC)) then return nil,true end
    local seat=valid(ps.Character) and ps.Character.Net_Seat
    local driven=valid(seat) and seat:GetOwner()
    for _,a in ipairs(owned) do
        local attached=same(a.Server_LastPlayerController) or same(a.Net_MovementOwnerPC)
            or (valid(driven) and driven:GetAddress()==a:GetAddress())
        if not observe(a.Net_OwnerCharacterId,attached) then return nil,true end
    end
    return bound and account or nil
end
-- Capture as soon as the player joins and keep it for that connection only.
-- Contradicting evidence withdraws it for the rest of the session.
local function identify(ps,owner,c,owned,s)
    local pc=ps:GetPlayerController()
    if not valid(pc) or not valid(pc.PlayerState) or pc.PlayerState:GetAddress()~=ps:GetAddress() then return end
    if s.controller~=pc:GetAddress() then s.controller,s.account=pc:GetAddress(),nil end
    local account,conflict=liveIdentity(ps,pc,owner,c,owned)
    if conflict or (s.account and account and s.account~=account) then s.conflict=true end
    if s.conflict then s.account=nil;return pc end
    s.account=s.account or account
    if not s.account then return pc end
    if c and c.OwnerCharacterId.UniqueNetId:ToString()==s.account then return pc,s.account,c.OwnerCharacterId end
    local g=ps.CharacterGuid
    return pc,s.account,{CharacterGuid={A=g.A,B=g.B,C=g.C,D=g.D},UniqueNetId=s.account}
end
-- ClientSpawnVehicle may place the owner in the driver's seat on success.
-- Use it unattended only for known towable models with no driving position.
local unattendedTrailer={
    CaravanTrailer_C=true, Flanker3_C=true, Eastwood_C=true,
    Conter_Rear_40ft_C=true, Conter_Lead_40ft_C=true,
}
local function attempt(state,ps,owner,c,s,origin,allowPersonal,now,owned)
    local pc,account,requester=identify(ps,owner,c,owned,s)
    local actors,vehicles={},{}
    for _,a in ipairs(owned) do actors[tostring(a.Net_VehicleId)]=a end
    if c then for i=1,#c.Vehicles do local v=c.Vehicles[i];vehicles[tostring(v.VehicleId)]=v end end
    local active,requested,blocked=0,0,0
    local deferred=false
    local cargoRequested=false
    s.unresolved={}
    for _,r in ipairs(s.previous) do
        local kind,id,model,company,route,stamp=table.unpack(r,1,6)
        local a=actors[id]
        if kind=="worker" then
            local v=vehicles[id]
            local match,fingerprint
            if v and c and guid(c.Guid)==company and v.VehicleKey:ToString()==model then match,fingerprint=routeFor(v,c) end
            -- If the company has not arrived yet, retain the saved intent across
            -- another disconnect. Once native data is present, changed routes win.
            if not c then s.unresolved[id]=r;blocked=blocked+1
            elseif match~=route or fingerprint~=stamp then blocked=blocked+1
            elseif v.VehicleState==2 then active=active+1
            elseif not account then s.unresolved[id]=r;blocked=blocked+1
            elseif not s.sent[id] and v.VehicleState==1 and valid(v.VehicleActor)
                and guid(v.VehicleActor.Net_OwnerCompanyGuid)==company
                and not mounted(v.VehicleActor) and not valid(v.VehicleActor.Controller) then
                -- Native route and route-point index take precedence. Never assign
                -- an old route, teleport an existing actor, or enter its seat.
                s.unresolved[id]=r
                s.sent[id]=true
                c.OwnerPC:ServerHandoverToCompanyAI(v.VehicleActor)
                requested=requested+1
            elseif s.sent[id] then s.unresolved[id]=r;requested=requested+1
            elseif v.VehicleState==0 then s.unresolved[id]=r;blocked=blocked+1
            else blocked=blocked+1 end
        elseif kind=="personal" and r[13]==owner then
            local key="personal:"..id
            local registered=vehicles[id]
            if registered and valid(registered.VehicleActor) then active=active+1
            elseif valid(a) then
                if guid(a.Net_OwnerCharacterId.CharacterGuid)==owner and guid(a.Net_OwnerCompanyGuid)==""
                    and a:GetClass():GetFName():ToString()==model then
                    active=active+1
                    if allowPersonal and account==r[14] and not cargoRequested and r[15] and r[15]~="" and manifest(a)~=r[15] then
                        cargoRequested=recoverCargo(state,pc,a,r[15],s.cargoSent)
                        deferred=deferred or cargoRequested
                    end
                else blocked=blocked+1 end
            elseif account and account~=r[14] then
                -- Another account's vehicle: never request it, never drop its record.
                s.unresolved[key]=r
                blocked=blocked+1
            else
                s.unresolved[key]=r
                if not unattendedTrailer[model] then
                    blocked=blocked+1
                elseif s.sent[key] then
                    -- Keep the checkpoint if the game rejects or delays a spawn.
                    if now-s.sent[key]<12 then deferred=true end
                    requested=requested+1
                elseif not allowPersonal or now < (s.nextSpawn or 0) or not requester then
                    deferred=true
                else
                    local pitch,yaw,roll=r[11]:match("^([^,]+),([^,]+),([^,]+)$")
                    local pos={X=tonumber(r[8])-origin.X,Y=tonumber(r[9])-origin.Y,Z=tonumber(r[10])-origin.Z}
                    local rot={Pitch=tonumber(pitch),Yaw=tonumber(yaw),Roll=tonumber(roll)}
                    s.sent[key]=now
                    s.nextSpawn=now+3
                    pc:ClientSpawnVehicle(tonumber(id),pos,rot,0,requester)
                    requested=requested+1
                    deferred=true
                end
            end
        end
    end
    -- Native login may restore both actors independently. Recover their saved hitch.
    for _,r in ipairs(s.previous) do
        local id,parent=r[2],r[12]
        if r[1]=="personal" and parent~="" then
            local trailer,tractor=actors[id],actors[parent]
            if valid(trailer) and valid(tractor) and pc and guid(trailer.Net_OwnerCharacterId.CharacterGuid)==owner
                and guid(tractor.Net_OwnerCharacterId.CharacterGuid)==owner and guid(tractor.Net_OwnerCompanyGuid)==""
                and guid(trailer.Net_OwnerCompanyGuid)=="" and not valid(trailer.Net_Tractor)
                and not mounted(trailer) and not mounted(tractor) then
                local p,q=trailer:K2_GetActorLocation(),tractor:K2_GetActorLocation()
                if (p.X-q.X)^2+(p.Y-q.Y)^2+(p.Z-q.Z)^2 <= 2500^2 and not s.hitched[id] then
                    if account~=r[14] then blocked=blocked+1;goto nextHitch end
                    if not allowPersonal then deferred=true;goto nextHitch end
                    s.hitched[id]=true
                    pc:ServerAttachTrailer(tractor,trailer)
                end
                requested=requested+1
            end
        end
        ::nextHitch::
    end
    return active,requested,blocked,deferred
end
local function includePending(rows,s)
    local observed={}
    for _,r in ipairs(rows) do observed[r[1]..":"..r[2]]=true end
    for id,r in pairs(s.unresolved) do
        if not observed[r[1]..":"..r[2]] then rows[#rows+1]=r end
    end
    return rows
end
local function readRequest(name)
    local f=io.open(base..name,"r"); if not f then return end
    local line=f:read("*l"); f:close()
    if not line then return end
    local token,deadline=line:match("^(%x+)%s+(%d+)$")
    if token and #token==32 and tonumber(deadline)>=os.time() then return token end
end
local function result(name,token,line)
    local path=base..name.."-"..token
    local f=assert(io.open(path..".tmp","w"))
    assert(f:write(line,"\n"))
    assert(f:close())
    assert(os.rename(path..".tmp",path))
end
-- One pass over the world's vehicles per tick, shared by every player in it.
-- Publish only a finished index: a partial one would look like missing vehicles.
local function vehicleIndex(state)
    local index
    return function(owner)
        if not index then
            local found={}
            for i=1,#state.Vehicles do
                local a=state.Vehicles[i]
                if valid(a) then
                    local id=guid(a.Net_OwnerCharacterId.CharacterGuid)
                    if id~="" then
                        found[id]=found[id] or {}
                        table.insert(found[id],a)
                    end
                end
            end
            index=found
        end
        return index[owner] or {}
    end
end
local report=function() end
local reported={}
-- Contain a failure to its own player or step. Log it once, not on every tick,
-- until that step succeeds again.
local function guarded(key,fn)
    local ok,err=pcall(fn)
    err=not ok and tostring(err) or nil
    if err and err~=reported[key] then report("fleet "..key..": "..err) end
    reported[key]=err
end
local function newSession(owner,now)
    local rows,save,problem=store(base,world,owner)
    if problem then report("fleet checkpoint "..owner..": "..problem) end
    if not rows then return {locked=true} end
    return {previous=rows,last=rows,save=save,joined=now,sent={},hitched={},cargoSent={},unresolved={},done=#rows==0}
end
local function sample(p,origin,now,ownedBy)
    local ps,owner,s=p.ps,p.owner,p.session
    s.sampledAt=now
    s.last=includePending(collect(ownedBy(owner),owner,p.company,origin),s)
    s.save(s.last)
    local loads={}
    for _,row in ipairs(s.last) do
        if row[15] and row[15]~="" then loads[#loads+1]=row[2]..":"..row[15] end
    end
    table.sort(loads)
    local signature=table.concat(loads,"|")
    if signature~=(s.loadSignature or "") or (signature~="" and s.wasSeated and not seated(ps)) then
        local pc=ps:GetPlayerController()
        if valid(pc) then pc:ClientSaveVehicles();s.loadSignature=signature end
    end
    s.wasSeated=seated(ps)
    if s.done then s.previous=s.last end
end
local function tick()
    local state=FindFirstOf("MotorTownGameState")
    if not valid(state) or not valid(state.Net_CompanySystem) then return end
    local id=guid(state.Net_WorldGuid); if id=="" then return end
    if world~=id then sessions={};world=id end
    local statics=StaticFindObject("/Script/Engine.Default__GameplayStatics")
    local origin=statics:GetWorldOriginLocation(state)
    local online,now={},os.time()
    local resume=readRequest("resume-request")
    local present,pending,blocked=0,0,0
    local ownedBy=vehicleIndex(state)
    local players,due=0,{}
    local function service(ps,owner)
        if not valid(ps.Character) then
            if sessions[owner] then sessions[owner].onFootSince=nil end
            return
        end
        local s=sessions[owner]
        if not s then s=newSession(owner,now);sessions[owner]=s end
        if s.locked then blocked=blocked+1;return end
        local c=companyFor(state,owner)
        if seated(ps) then s.onFootSince=nil
        elseif not s.onFootSince then s.onFootSince=now end
        if (not s.done and now-s.joined>=12) or resume then
            local ready=s.onFootSince and now-s.onFootSince>=5 and now-s.joined>=12
            local a,b,d,deferred=attempt(state,ps,owner,c,s,origin,ready,now,ownedBy(owner))
            s.sampled=true
            present,pending,blocked=present+a,pending+b,blocked+d
            s.done=not deferred and ((b==0 and d==0) or now-s.joined>=35)
        elseif not s.done then
            identify(ps,owner,c,ownedBy(owner),s)
        end
        -- Preserve unresolved startup intents while native sync arrives.
        if (s.done or s.sampled) and (not s.sampledAt or now<s.sampledAt or now-s.sampledAt>=interval) then
            due[#due+1]={ps=ps,owner=owner,company=c,session=s}
        end
    end
    for i=1,#state.PlayerArray do
        guarded("player slot "..i,function()
            local ps=state.PlayerArray[i]
            if not valid(ps) or yes(ps.bIsABot) then return end
            local owner=guid(ps.CharacterGuid)
            if owner=="" then return end
            online[owner]=true
            players=players+1
            guarded("player "..owner,function() service(ps,owner) end)
        end)
    end
    -- Spread sampling and disk writes over the interval, longest-waiting first.
    table.sort(due,function(a,b)
        local x,y=a.session.sampledAt or 0,b.session.sampledAt or 0
        return x<y or (x==y and a.owner<b.owner)
    end)
    for i=1,math.min(#due,math.ceil(players/interval)) do
        guarded("checkpoint "..due[i].owner,function() sample(due[i],origin,now,ownedBy) end)
    end
    for owner,s in pairs(sessions) do
        if not online[owner] then
            if not s.locked then guarded("logout "..owner,function() s.save(s.last) end) end
            sessions[owner]=nil
        end
    end
    if resume then
        local msg=not next(online) and "offline" or string.format("present=%d requested=%d unavailable=%d",present,pending,blocked)
        result("resume",resume,msg);os.remove(base.."resume-request")
    end
end
local function hookLogout(log)
    -- This callback runs before the company system removes the player. A polling
    -- fallback below persists the last online sample if UE4SS cannot hook it.
    local registered,why=pcall(RegisterHook,"/Script/MotorTown.MTCompanySystem:OnPlayerStateRemoved",
        function(_,param)
            local success,failure=pcall(function()
                local ps=param:get()
                if not valid(ps) then return end
                local owner=guid(ps.CharacterGuid)
                local s=sessions[owner]
                if not s or s.locked then return end
                -- Actors and hitches can already be gone in this callback.
                s.save(s.last)
            end)
            if not success then log("fleet logout: "..tostring(failure)) end
        end)
    if not registered then log("fleet logout fallback: "..tostring(why)) end
end
local function start(log)
    report=log
    local probe,problem=io.open(base.."write-test","w")
    if probe then probe:close();os.remove(base.."write-test")
    else log("fleet checkpoints cannot be written: "..tostring(problem)) end
    hookLogout(log)
    LoopInGameThreadWithDelay(1000,function()
        guarded("tick",tick)
        return false
    end)
end
return {tick=tick,start=start}
