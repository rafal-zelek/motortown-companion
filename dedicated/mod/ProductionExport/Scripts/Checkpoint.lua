local store = require("CheckpointStore")
local runtime = rawget(_G, "mtmod_context") and mtmod_context.runtime_root or "Z:/runtime"
local base = runtime .. "/fleet-checkpoints/"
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

local function collect(state,owner,c,origin)
    local rows={}
    local function add(kind,a,model,company,route,stamp,index)
        if a.Net_VehicleId <= 0 then return end
        local p,r=a:K2_GetActorLocation(),a:K2_GetActorRotation()
        local tractor=a.Net_Tractor
        rows[#rows+1]={kind,tostring(a.Net_VehicleId),model,company,route,stamp,tostring(index),
            p.X+origin.X,p.Y+origin.Y,p.Z+origin.Z,r.Pitch..","..r.Yaw..","..r.Roll,
            valid(tractor) and tostring(tractor.Net_VehicleId) or "",owner,kind=="personal" and a.Net_OwnerCharacterId.UniqueNetId:ToString() or "",
            kind=="personal" and manifest(a) or ""}
    end
    for i=1,#state.Vehicles do
        local a=state.Vehicles[i]
        if valid(a) and guid(a.Net_OwnerCharacterId.CharacterGuid)==owner and guid(a.Net_OwnerCompanyGuid)=="" then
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
-- Only resolve the owner through the controller currently attached to this
-- PlayerState. The Web API provides the platform ID when company sync is absent.
local function currentPlayer(ps,owner,c)
    local pc=ps:GetPlayerController()
    if not valid(pc) or not valid(pc.PlayerState) or pc.PlayerState:GetAddress()~=ps:GetAddress() then return end
    if c then return pc,c.OwnerCharacterId end
    local f=io.open(base.."identities","r")
    if f then
        local observed=tonumber(f:read("*l"))
        local age=observed and os.time()-observed
        if age and age>=0 and age<=12 then
            for line in f:lines() do
                local char,account=line:match("^(%x+)%s+(%S+)$")
                if char==owner then
                    f:close()
                    local g=ps.CharacterGuid
                    return pc,{CharacterGuid={A=g.A,B=g.B,C=g.C,D=g.D},UniqueNetId=account},account
                end
            end
        end
        f:close()
    end
    local request=assert(io.open(base.."identity-request","w"))
    assert(request:close())
    return pc
end
-- ClientSpawnVehicle may place the owner in the driver's seat on success.
-- Use it unattended only for known towable models with no driving position.
local unattendedTrailer={
    CaravanTrailer_C=true, Flanker3_C=true, Eastwood_C=true,
    Conter_Rear_40ft_C=true, Conter_Lead_40ft_C=true,
}
local function attempt(state,ps,owner,c,s,origin,allowPersonal,now)
    local pc,requester,account=currentPlayer(ps,owner,c)
    if requester and not account then account=requester.UniqueNetId:ToString() end
    local actors,vehicles={},{}
    for i=1,#state.Vehicles do
        local a=state.Vehicles[i]
        if valid(a) and guid(a.Net_OwnerCharacterId.CharacterGuid)==owner then
            actors[tostring(a.Net_VehicleId)]=a
        end
    end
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
                    if allowPersonal and pc and not cargoRequested and r[15] and r[15]~="" and manifest(a)~=r[15] then
                        cargoRequested=recoverCargo(state,pc,a,r[15],s.cargoSent)
                        deferred=deferred or cargoRequested
                    end
                else blocked=blocked+1 end
            elseif requester and account~=r[14] then blocked=blocked+1
            else
                s.unresolved[key]=r
                if not unattendedTrailer[model] then
                    blocked=blocked+1
                elseif s.sent[key] then
                    -- Keep the checkpoint if the game rejects or delays a spawn.
                    if now-s.sent[key]<12 then deferred=true end
                    requested=requested+1
                elseif not allowPersonal or now < (s.nextSpawn or 0) or not pc or not requester then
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
local function tick()
    local state=FindFirstOf("MotorTownGameState")
    if not valid(state) or not valid(state.Net_CompanySystem) then return end
    local id=guid(state.Net_WorldGuid); if id=="" then return end
    if world~=id then sessions={};world=id end
    local statics=StaticFindObject("/Script/Engine.Default__GameplayStatics")
    local origin=statics:GetWorldOriginLocation(state)
    local online,now={},os.time()
    local resume,shutdown=readRequest("resume-request"),readRequest("shutdown-request")
    local present,pending,blocked=0,0,0
    for i=1,#state.PlayerArray do
        local ps=state.PlayerArray[i]
        if valid(ps) and not yes(ps.bIsABot) then
            local owner=guid(ps.CharacterGuid)
            if owner~="" then
                online[owner]=true
                if not valid(ps.Character) then
                    if sessions[owner] then sessions[owner].onFootSince=nil end
                    goto nextPlayer
                end
                local c=companyFor(state,owner)
                local s=sessions[owner]
                if not s then
                    local rows,save=store(base,world,owner)
                    s={previous=rows,last=rows,save=save,joined=now,sent={},hitched={},cargoSent={},unresolved={},done=#rows==0}
                    sessions[owner]=s
                end
                if seated(ps) then s.onFootSince=nil
                elseif not s.onFootSince then s.onFootSince=now end
                if (not s.done and now-s.joined>=12) or resume then
                    local ready=s.onFootSince and now-s.onFootSince>=5 and now-s.joined>=12
                    local a,b,d,deferred=attempt(state,ps,owner,c,s,origin,ready,now)
                    s.sampled=true
                    present,pending,blocked=present+a,pending+b,blocked+d
                    s.done=not deferred and ((b==0 and d==0) or now-s.joined>=35)
                end
                -- Preserve unresolved startup intents while native sync arrives.
                if (s.done or s.sampled) and (not s.lastSaved or now-s.lastSaved>=5 or shutdown) then
                    s.last=includePending(collect(state,owner,c,origin),s)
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
                    s.lastSaved=now
                    if s.done then s.previous=s.last end
                end
            end
        end
        ::nextPlayer::
    end
    for owner,s in pairs(sessions) do
        if not online[owner] then s.save(s.last);sessions[owner]=nil end
    end
    if shutdown then result("shutdown",shutdown,"saved");os.remove(base.."shutdown-request") end
    if resume then
        local msg=not next(online) and "offline" or string.format("present=%d requested=%d unavailable=%d",present,pending,blocked)
        result("resume",resume,msg);os.remove(base.."resume-request")
    end
end
local function start(log)
    -- This callback runs before the company system removes the player. A polling
    -- fallback below persists the last online sample if UE4SS cannot hook it.
    local registered,why=pcall(RegisterHook,"/Script/MotorTown.MTCompanySystem:OnPlayerStateRemoved",
        function(_,param)
            local success,failure=pcall(function()
                local ps=param:get()
                if not valid(ps) then return end
                local owner=guid(ps.CharacterGuid)
                local s=sessions[owner]
                if not s then return end
                -- Actors and hitches can already be gone in this callback.
                s.save(s.last)
            end)
            if not success then log("fleet logout: "..tostring(failure)) end
        end)
    if not registered then log("fleet logout fallback: "..tostring(why)) end
    local lastError
    LoopInGameThreadWithDelay(1000,function()
        local ok,err=pcall(tick)
        if not ok and tostring(err)~=lastError then log("fleet: "..tostring(err)) end
        lastError=not ok and tostring(err) or nil
        return false
    end)
end
return {tick=tick,start=start}
