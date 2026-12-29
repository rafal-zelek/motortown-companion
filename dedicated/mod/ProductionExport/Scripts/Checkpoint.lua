local store = require("CheckpointStore")
local context, root = require("Context")()
local base = root .. "/"
-- Seconds between samples of one player's fleet. Unchanged fleets are not rewritten.
local interval = context.config.resume.checkpoint_interval
assert(type(interval) == "number" and interval >= 5 and interval <= 300 and interval == math.floor(interval),
    "checkpoint_interval must be a whole number between 5 and 300")
-- Login-time rows are applied for at most this long; the rest waits for the next login.
local resumeLimit = 600
-- A vehicle missing beside entries that could not be attributed is kept this long.
local doubtLimit = 60
-- Consecutive unreadable vehicle lists after which the readable part is saved.
local indexLimit = 3
-- A saved AI driver waits this long for the trailer its truck was saved with.
local trailerLimit = 120
-- Farther apart than this (25 m), a trailer is not hitched and a player who drives on has left it.
local hitchRange = 2500
local sessions = {}
local world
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
-- For events which can recur: at most one line per key in ten minutes.
local announced={}
local function announce(key,message,now)
    local last=announced[key]
    if last and now>=last and now-last<600 then return end
    announced[key]=now
    report("fleet "..key..": "..message)
end
local function rowKey(r) return r[1]..":"..r[2] end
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
-- nil means "not observed", never "has no company". One unreadable company must
-- not hide everybody else's.
local function companyFor(state,owner)
    local companies=state.Net_CompanySystem.Server_Companies
    local function matching(i)
        local c=companies[i]
        if not yes(c.bIsCorporation) and not yes(c.bDeactivated) and guid(c.OwnerCharacterId.CharacterGuid)==owner
            and valid(c.OwnerPC) and valid(c.OwnerPC.PlayerState)
            and guid(c.OwnerPC.PlayerState.CharacterGuid)==owner
            and guid(c.OwnerPC.PlayerState.OwnCompanyGuid)==guid(c.Guid) then return c end
    end
    for i=1,#companies do
        local ok,c=pcall(matching,i)
        if ok and c then return c end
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
-- before is the last known manifest: slots which cannot be read keep its items.
local function manifest(vehicle,before)
    local items,known={},{}
    for i=1,#vehicle.CargoSpaces do
        local space=vehicle.CargoSpaces[i]
        if valid(space) then
            local seen={}
            known[i]=true
            for _,list in ipairs({space.Net_Cargos,space.Net_DroppedCargos}) do
                for j=1,#list do
                    local cargo=list[j]
                    if not valid(cargo) then known[i]=nil
                    elseif not seen[cargo:GetAddress()] and cargo.Net_DeliveryId>0 then
                        seen[cargo:GetAddress()]=true
                        items[#items+1]=table.concat({i,cargo.Net_DeliveryId,encode(cargo.Net_CargoKey:ToString()),
                            encode(cargo:GetFullName())},"@")
                    end
                end
            end
        end
    end
    if before and before:match("^([^;]+)")==cargoSession then
        local have={}
        for _,item in ipairs(items) do have[item]=true end
        for item,slot in before:gmatch(";((%d+)@[^;]+)") do
            if not known[tonumber(slot)] and not have[item] then items[#items+1]=item end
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

-- The saved hitches of this login. A link lasts until the trailer was seen hitched
-- once, or until the player shows that it is over. While it lasts, a trailer
-- standing alone means "not hitched yet", not "unhitched".
local function begin(s,rows)
    s.previous,s.login,s.links,s.workers=rows,{},{},{}
    for _,r in ipairs(rows) do
        s.login[rowKey(r)]=r
        if r[1]=="worker" then s.workers[r[2]]=true
        elseif r[12]~="" then s.links[r[2]]=r end
    end
end
local function byId(owned,c)
    local actors,vehicles={},{}
    for _,a in ipairs(owned) do actors[tostring(a.Net_VehicleId)]=a end
    if c then for i=1,#c.Vehicles do local v=c.Vehicles[i];vehicles[tostring(v.VehicleId)]=v end end
    return actors,vehicles
end
local function apart(a,b)
    local p,q=a:K2_GetActorLocation(),b:K2_GetActorLocation()
    return math.sqrt((p.X-q.X)^2+(p.Y-q.Y)^2+(p.Z-q.Z)^2)
end
-- The tractor's actor, whether it is in the player's own company, and whether the AI has it.
local function tractorOf(id,actors,vehicles)
    local v=vehicles[id]
    local hired=v and valid(v.VehicleActor) and tostring(v.VehicleActor.Net_VehicleId)==id
    return actors[id] or hired and v.VehicleActor or nil,hired,hired and v.VehicleState==2
end
local function observeLinks(s,ps,actors,vehicles)
    if not next(s.links) then return end
    local function over(id) s.links[id]=nil;s.hitched[id]=true end
    local towing={}
    for id,a in pairs(actors) do
        if valid(a) and valid(a.Net_Tractor) then
            if s.links[id] then s.linked[id]=true;over(id) end
            local saved=s.login["personal:"..id]
            local tractor=tostring(a.Net_Tractor.Net_VehicleId)
            if not saved or saved[12]~=tractor then towing[tractor]=true end
        end
    end
    local driven=seated(ps) and ps.Character.Net_Seat:GetOwner()
    for id,r in pairs(s.links) do
        local trailer,tractor=actors[id],tractorOf(r[12],actors,vehicles)
        -- The tractor pulls something else now, or the player drove it away alone.
        if towing[r[12]] or valid(trailer) and valid(tractor) and valid(driven)
            and driven:GetAddress()==tractor:GetAddress() and apart(trailer,tractor)>hitchRange then over(id) end
    end
end

-- Read one player's fleet. Whatever could not be read keeps its row from s.last:
-- only a positive observation may remove something from a checkpoint.
-- Millimetre and 0.01 degree precision: a parked vehicle compares equal.
local function collect(owned,owner,c,origin,s,index,now,ps)
    local rows,last,seen,present,keep={},{},{},{},{}
    local broken,brief,allWorkers=index.partial,index.doubt,not c
    for _,r in ipairs(s.last) do last[rowKey(r)]=r end
    s.heldCargo={}
    local function add(kind,a,model,company,route,stamp,position,identity)
        local id=tostring(a.Net_VehicleId)
        local before=last[kind..":"..id]
        local p,r=a:K2_GetActorLocation(),a:K2_GetActorRotation()
        local account=identity.UniqueNetId:ToString()
        if account=="" and before then account=before[14] end
        local tractor,parent=a.Net_Tractor,""
        if valid(tractor) then parent=tractor.Net_VehicleId>0 and tostring(tractor.Net_VehicleId) end
        -- A tractor which left the world first does not prove that it was unhitched.
        if before and (not parent or parent=="" and last["personal:"..before[12]] and not present[before[12]]) then
            parent=before[12]
        end
        local cargo=""
        if kind=="personal" then
            -- An unfinished resume is no evidence: keep the saved hitch and cargo.
            local link=s.links[id]
            if link and not last["personal:"..link[12]] and not last["worker:"..link[12]] then s.links[id],link=nil,nil end
            if link and parent=="" then parent=link[12] end
            cargo=manifest(a,before and before[15])
            if cargo~="" then s.loaded[id]=true
            elseif before and not s.loaded[id] and (link or not s.done) and (before[15] or "")~="" then
                cargo,s.heldCargo[id]=before[15],true
            end
        end
        rows[#rows+1]={kind,id,model,company,route,stamp,tostring(position),
            string.format("%.1f",p.X+origin.X),string.format("%.1f",p.Y+origin.Y),string.format("%.1f",p.Z+origin.Z),
            string.format("%.2f,%.2f,%.2f",r.Pitch,r.Yaw,r.Roll),
            parent or "",owner,account,cargo}
        seen[kind..":"..id]=true
    end
    -- An unreadable vehicle does not stop the others from being saved.
    local function each(what,fn)
        local ok,err=pcall(fn)
        if not ok then announce("checkpoint "..owner,what.." unreadable, keeping its saved state: "..tostring(err),now) end
        return ok
    end
    for _,a in ipairs(owned) do
        if not pcall(function() present[tostring(a.Net_VehicleId)]=true end) then broken=true end
    end
    -- If this fails, the links stay as they are and so do the saved hitches.
    each("hitches",function() observeLinks(s,ps,byId(owned,c)) end)
    for _,a in ipairs(owned) do
        local id
        if not each("vehicle",function()
            if a.Net_VehicleId<=0 then brief=true;return end
            id="personal:"..tostring(a.Net_VehicleId)
            if guid(a.Net_OwnerCompanyGuid)=="" then
                add("personal",a,a:GetClass():GetFName():ToString(),"","","",-1,a.Net_OwnerCharacterId)
            end
        end) then
            if id then keep[id]=true else broken=true end
        end
    end
    if c and not each("company fleet",function()
        for i=1,#c.Vehicles do
            local id
            if not each("company vehicle",function()
                local v=c.Vehicles[i]
                id="worker:"..tostring(v.VehicleId)
                local a=v.VehicleActor
                if v.VehicleState==2 then
                    local route,stamp=routeFor(v,c)
                    if route and valid(a) and a.Net_VehicleId>0 then
                        add("worker",a,v.VehicleKey:ToString(),guid(c.Guid),route,stamp,v.RoutePointIndex,c.OwnerCharacterId)
                    elseif guid(v.Setting.RouteGuid)~="" then keep[id]=true end
                elseif v.VehicleState==0 then keep[id]=now-(s.missing[id] or now)<doubtLimit
                elseif s.unresolved[id] and valid(a) and mounted(a) and not (s.sent[id] and now-s.sent[id]<12) then
                    -- The player drives it: the saved AI assignment is over.
                    s.settled[id],s.unresolved[id]=true,nil
                end
            end) then
                if id then keep[id]=true else allWorkers=true end
            end
        end
    end) then allWorkers=true end
    -- Rows seen live need no further recovery, now or later in this session.
    for id in pairs(seen) do s.unresolved[id],s.missing[id],s.settled[id]=nil,nil,true end
    for id,r in pairs(last) do
        if not seen[id] and not s.unresolved[id] then
            local since=s.missing[id] or now
            local kept=keep[id]
            if allWorkers and r[1]=="worker" then kept,since=true,nil
            elseif r[1]=="worker" then -- The company was read: keep alone decides.
            elseif broken then kept,since=true,nil
            elseif not kept and not present[r[2]] then
                -- Vehicles leave the world one by one at logout. Believe an absence
                -- only when the next sample shows it too.
                kept=since==now or ((brief or index.ownerless[r[2]]) and now-since<doubtLimit)
            end
            s.missing[id]=since
            if kept then rows[#rows+1]=r else s.missing[id]=nil end
        end
    end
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
-- The accounts which a checkpoint already names for its character.
local function accountsIn(rows)
    local found={}
    for _,r in ipairs(rows) do if r[14]~="" then found[r[14]]=true end end
    return found
end
-- A character belongs to the account it was saved with. Another account showing
-- the same character may neither use nor overwrite the checkpoint.
local function refuse(owner,s)
    if s.refused or not s.account or not next(s.bound) or s.bound[s.account] then return s.refused end
    s.refused=true
    report("fleet identity "..owner..": the live account differs from the one in the checkpoint; "
        .."not resuming and not saving for this login")
    return true
end
-- Capture as soon as the player joins and keep it for that connection only.
-- Contradicting evidence withdraws it for the rest of the session.
local function identify(ps,owner,c,owned,s)
    local pc=ps:GetPlayerController()
    if not valid(pc) or not valid(pc.PlayerState) or pc.PlayerState:GetAddress()~=ps:GetAddress() then return end
    local account,conflict=liveIdentity(ps,pc,owner,c,owned)
    if conflict or (s.account and account and s.account~=account) then s.conflict=true end
    if s.conflict then s.account=nil;return pc end
    s.account=s.account or account
    if not s.account then return pc end
    if refuse(owner,s) then return pc end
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
-- Native login may restore both actors independently. Recover their saved hitch, once.
-- The game may also start a saved AI driver by itself, within seconds and before the
-- player is on foot, so its truck is served first; early means "only those".
local function hitch(pc,account,owner,c,s,actors,vehicles,allowPersonal,now,early)
    local requested,blocked,deferred=0,0,false
    for _,r in ipairs(s.previous) do
        local id,parent=r[2],r[12]
        if r[1]=="personal" and parent~="" then
            local trailer,tractor,hired,ai=actors[id],tractorOf(parent,actors,vehicles)
            if early and not ai then goto nextHitch end
            -- Seen hitched to anything: leave it alone if the player unhitches it.
            if valid(trailer) and valid(trailer.Net_Tractor) then s.hitched[id]=true end
            local function wait(reason)
                if s.links[id] then s.why["trailer "..id.." -> truck "..parent]=reason end
            end
            if not valid(trailer) then wait("trailer not in the world");goto nextHitch end
            if not valid(tractor) then wait("truck not in the world");goto nextHitch end
            local character,company=guid(tractor.Net_OwnerCharacterId.CharacterGuid),guid(tractor.Net_OwnerCompanyGuid)
            if pc and guid(trailer.Net_OwnerCharacterId.CharacterGuid)==owner
                and (character==owner or hired and character=="")
                and (company=="" or hired and company==guid(c.Guid))
                and guid(trailer.Net_OwnerCompanyGuid)=="" and not valid(trailer.Net_Tractor)
                and not mounted(trailer) and (ai or not mounted(tractor)) then
                local distance=apart(trailer,tractor)
                if s.hitched[id] then wait("hitch requested, not confirmed")
                elseif distance>hitchRange then
                    wait(string.format("truck is %.0f m away",distance/100))
                else
                    if account~=r[14] then wait("account not proven");blocked=blocked+1;goto nextHitch end
                    if ai then
                        -- Leave the game a moment to hitch it, and never hitch to a moving truck.
                        s.loose[id]=s.loose[id] or now
                        if now-s.loose[id]<3 then deferred=true;goto nextHitch end
                        local v=tractor:GetVelocity()
                        if v.X^2+v.Y^2>300^2 then wait("truck is moving");blocked=blocked+1;goto nextHitch end
                    elseif not allowPersonal and not (hired and s.workers[parent]) then
                        wait("waiting for the player to be on foot");deferred=true;goto nextHitch
                    end
                    wait("hitch requested, not confirmed")
                    s.hitched[id]=true
                    pc:ServerAttachTrailer(tractor,trailer)
                end
                requested=requested+1
            elseif not valid(trailer.Net_Tractor) then
                wait(mounted(tractor) and "truck is in use" or "not eligible (owner, company or seat)")
            end
        end
        ::nextHitch::
    end
    return requested,blocked,deferred
end
local function attempt(state,ps,owner,c,s,origin,allowPersonal,now,owned)
    s.why={}
    local pc,account,requester=identify(ps,owner,c,owned,s)
    if s.refused then return 0,0,1,false end
    if #s.previous>0 then s.resumed=true end
    local actors,vehicles=byId(owned,c)
    observeLinks(s,ps,actors,vehicles)
    -- The trailer which this truck was saved with and which is not back on it yet.
    local function awaited(truck)
        for id,r in pairs(s.links) do if r[12]==truck then return id end end
    end
    local active,requested,blocked=0,0,0
    local deferred=false
    local cargoRequested=false
    -- Published only when complete: a failure below must not forget any row.
    local unresolved={}
    for _,r in ipairs(s.previous) do
        local kind,id,model,company,route,stamp=table.unpack(r,1,6)
        local a,key=actors[id],rowKey(r)
        if kind=="worker" then
            local v=vehicles[id]
            local match,fingerprint
            if v and c and guid(c.Guid)==company and v.VehicleKey:ToString()==model then match,fingerprint=routeFor(v,c) end
            local truck=v and valid(v.VehicleActor) and v.VehicleActor
            local controller=truck and valid(truck.Controller) and truck.Controller
            local function wait(reason) s.why["driver "..id]=reason end
            -- Either the AI has it, or the player took it since: this row is spent.
            if v and v.VehicleState==2 then s.settled[key]=true
            elseif truck and not (s.sent[key] and now-s.sent[key]<12) and (mounted(truck)
                or controller and pc and controller:GetAddress()==pc:GetAddress()) then s.settled[key]=true end
            -- If the company has not arrived yet, retain the saved intent across
            -- another disconnect. Once native data is present, changed routes win.
            if s.settled[key] then
                if v and v.VehicleState==2 then active=active+1 end
            elseif not c then wait("company not loaded");unresolved[key]=r;blocked=blocked+1
            elseif match~=route or fingerprint~=stamp then wait("route changed");blocked=blocked+1
            elseif not account or (r[14]~="" and r[14]~=account) then
                wait("account not proven");unresolved[key]=r;blocked=blocked+1
            elseif s.sent[key] then
                wait("requested, not confirmed");unresolved[key]=r;requested=requested+1
                if now-s.sent[key]<12 then deferred=true end
            elseif v.VehicleState==1 and truck and guid(truck.Net_OwnerCompanyGuid)==company and not controller then
                -- Native route and route-point index take precedence. Never assign
                -- an old route, teleport an existing actor, or enter its seat.
                unresolved[key]=r
                local trailer=awaited(id)
                if trailer and now-(s.deadline-resumeLimit)<trailerLimit then
                    -- Once the AI has the truck it drives off, with or without its trailer.
                    wait("waiting for trailer "..trailer)
                    blocked,deferred=blocked+1,true
                else
                    if trailer then
                        report(string.format("fleet resume %s: driver %s starts without trailer %s, not hitched after %d s",
                            owner,id,trailer,trailerLimit))
                    end
                    wait("requested, not confirmed")
                    s.sent[key]=now
                    c.OwnerPC:ServerHandoverToCompanyAI(truck)
                    requested,deferred=requested+1,true
                end
            else wait("truck not available");unresolved[key]=r;blocked=blocked+1 end
        elseif kind=="personal" and r[13]==owner then
            local function wait(reason) s.why["vehicle "..id]=reason end
            local registered=vehicles[id]
            if registered and valid(registered.VehicleActor) then s.settled[key]=true;active=active+1
            elseif valid(a) then
                if guid(a.Net_OwnerCharacterId.CharacterGuid)==owner and guid(a.Net_OwnerCompanyGuid)==""
                    and a:GetClass():GetFName():ToString()==model then
                    s.settled[key]=true
                    active=active+1
                    if r[15] and r[15]~="" then
                        local current=manifest(a)
                        -- Cargo seen aboard is recovered. If it leaves again, the player unloaded it.
                        for name in current:gmatch(";%d+@%d+@[^@;]+@([^@;]+)") do s.cargoSent[name]=true end
                        if current~="" then s.loaded[id]=true end
                        if allowPersonal and account==r[14] and not cargoRequested and current~=r[15] then
                            cargoRequested=recoverCargo(state,pc,a,r[15],s.cargoSent)
                            deferred=deferred or cargoRequested
                        end
                    end
                else wait("owner or model differs");blocked=blocked+1 end
            elseif s.settled[key] then
                -- It was here during this login and is gone: the player's doing.
            elseif account and account~=r[14] then
                -- Another account's vehicle: never request it, never drop its record.
                wait("saved for another account")
                unresolved[key]=r
                blocked=blocked+1
            else
                unresolved[key]=r
                if not unattendedTrailer[model] then
                    wait("not returned by the game, cannot be requested")
                    blocked=blocked+1
                elseif s.sent[key] then
                    -- Keep the checkpoint if the game rejects or delays a spawn.
                    wait("requested, not confirmed")
                    if now-s.sent[key]<12 then deferred=true end
                    requested=requested+1
                elseif not allowPersonal or now < (s.nextSpawn or 0) or not requester then
                    wait(not requester and "account not proven" or "waiting for the player to be on foot")
                    deferred=true
                else
                    local pitch,yaw,roll=r[11]:match("^([^,]+),([^,]+),([^,]+)$")
                    local pos={X=tonumber(r[8])-origin.X,Y=tonumber(r[9])-origin.Y,Z=tonumber(r[10])-origin.Z}
                    local rot={Pitch=tonumber(pitch),Yaw=tonumber(yaw),Roll=tonumber(roll)}
                    s.sent[key]=now
                    s.nextSpawn=now+3
                    wait("requested, not confirmed")
                    pc:ClientSpawnVehicle(tonumber(id),pos,rot,0,requester)
                    requested=requested+1
                    deferred=true
                end
            end
        end
    end
    local asked,refusedHitches,waiting=hitch(pc,account,owner,c,s,actors,vehicles,allowPersonal,now)
    requested,blocked,deferred=requested+asked,blocked+refusedHitches,deferred or waiting
    s.unresolved=unresolved
    return active,requested,blocked,deferred
end
-- One line per login, once resuming has ended or the player has left.
local function summarize(owner,s)
    if s.summarized or not s.resumed then return end
    s.summarized=true
    local back,vehicles,working,drivers,hitched,trailers=0,0,0,0,0,0
    for key,r in pairs(s.login) do
        local live=s.settled[key] and 1 or 0
        if r[1]=="worker" then drivers,working=drivers+1,working+live
        else
            vehicles,back=vehicles+1,back+live
            if r[12]~="" then trailers,hitched=trailers+1,hitched+(s.linked[r[2]] and 1 or 0) end
        end
    end
    local waiting={}
    for what,reason in pairs(s.why) do waiting[#waiting+1]=what..": "..reason end
    table.sort(waiting)
    local count=#waiting
    if count>12 then waiting[13]="and "..(count-12).." more" end
    report(string.format("fleet resume %s: restored %d of %d vehicles, %d of %d AI drivers, hitched %d of %d trailers; "
        .."%d pending or blocked%s",owner,back,vehicles,working,drivers,hitched,trailers,count,
        count>0 and " ("..table.concat(waiting,"; ",1,math.min(count,13))..")" or ""))
end
local function includePending(rows,s)
    local observed={}
    for _,r in ipairs(rows) do observed[rowKey(r)]=true end
    for id,r in pairs(s.unresolved) do
        if not observed[id] then rows[#rows+1]=r end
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
-- An index with an unreadable vehicle would look like a missing vehicle, so nobody
-- is resumed or saved from it. If that persists, saving continues without the
-- unreadable vehicles, which keep their saved rows; resuming stays suspended.
local indexFailures=0
local function vehicleIndex(state,now)
    local index
    return function()
        if index then return index end
        index={owners={},ownerless={},failed=0}
        local vehicles
        local function classify(i)
            local a=vehicles[i]
            if not valid(a) then index.doubt=true;return end
            local id=guid(a.Net_OwnerCharacterId.CharacterGuid)
            if id~="" then
                index.owners[id]=index.owners[id] or {}
                table.insert(index.owners[id],a)
            elseif a.Net_VehicleId>0 then index.ownerless[tostring(a.Net_VehicleId)]=true end
        end
        local count,why=0,nil
        local ok,err=pcall(function() vehicles=state.Vehicles;count=#vehicles end)
        if not ok then index.failed,why=1,err end
        for i=1,count do
            local fine,problem=pcall(classify,i)
            if not fine then index.failed,why=index.failed+1,why or problem end
        end
        if index.failed==0 then indexFailures=0;return index end
        indexFailures=indexFailures+1
        if indexFailures==1 then announce("vehicles",tostring(why).."; saving is suspended",now) end
        if indexFailures==indexLimit then
            report(string.format("fleet vehicles: WARNING %d vehicle(s) still unreadable; saving everything else and "
                .."keeping them as last saved, resuming nothing until they can be read: %s",index.failed,tostring(why)))
        end
        index.partial=indexFailures>=indexLimit
        index.suspended=not index.partial
        return index
    end
end
local function newSession(owner,now)
    local rows,save,problem,refresh,unavailable=store(base,world,owner)
    if unavailable then
        announce("checkpoints",problem.."; nothing is saved or resumed until it returns",now)
        return {waiting=now+interval}
    end
    if problem then report("fleet checkpoint "..owner..": "..problem) end
    if not rows then return {locked=true} end
    local s={last=rows,save=save,refresh=refresh,joined=now,sent={},hitched={},cargoSent={},
        linked={},loose={},loaded={},why={},settled={},missing={},unresolved={},bound=accountsIn(rows),done=#rows==0}
    begin(s,rows)
    for _,r in ipairs(rows) do s.unresolved[rowKey(r)]=r end
    return s
end
-- The files changed under this session: the directory was mounted or restored late.
-- Live vehicles win, everything else in the found generation is kept as pending, and
-- it is resumed unless this login has already been through a resume.
local function adopt(owner,s,found,now)
    announce("generation "..owner,"found a generation this session had not loaded; merging it",now)
    s.bound=accountsIn(found)
    if refuse(owner,s) then return end
    local live={}
    for _,r in ipairs(s.last) do live[rowKey(r)]=true end
    local previous=table.move(found,1,#found,1,{})
    for key,r in pairs(s.unresolved) do previous[#previous+1]=r;live[key]=true end
    for _,r in ipairs(found) do
        local key=rowKey(r)
        if not live[key] and not s.settled[key] then s.unresolved[key]=r end
    end
    s.last=includePending(table.move(s.last,1,#s.last,1,{}),s)
    if not s.resumed then
        begin(s,previous)
        s.done,s.sampled,s.deadline,s.joined=#previous==0,false,nil,now
    end
end
local function persist(owner,s,now)
    local _,found=s.save(s.last)
    if found then adopt(owner,s,found,now) end
    return found
end
-- The last write for a connection. There is no later sample to merge into.
local function finish(owner,s,now)
    if s.locked or s.waiting or s.refused then return end
    summarize(owner,s)
    if persist(owner,s,now) and not s.refused then persist(owner,s,now) end
end
-- Vehicles stamped with an account the checkpoint does not know are not recorded:
-- they would make that account a legitimate one.
local function ownRows(rows,owner,s,now)
    if not next(s.bound) then
        local accounts=accountsIn(rows)
        if s.account then s.bound={[s.account]=true}
        elseif next(accounts) and not next(accounts,(next(accounts))) then s.bound=accounts
        else return rows end
    end
    local kept={}
    for _,r in ipairs(rows) do
        if r[14]=="" or s.bound[r[14]] then kept[#kept+1]=r
        else announce("identity "..owner,"a vehicle of this character names another account and is not saved",now) end
    end
    return kept
end
local function sample(p,origin,now,getIndex)
    local ps,owner,s=p.ps,p.owner,p.session
    local index=getIndex()
    if index.suspended then return end
    s.sampledAt=now
    s.last=includePending(ownRows(collect(index.owners[owner] or {},owner,p.company,origin,s,index,now,ps),owner,s,now),s)
    if persist(owner,s,now) then return end
    guarded("slow checkpoint "..owner,s.refresh)
    local loads={}
    for _,row in ipairs(s.last) do
        if row[15] and row[15]~="" and not s.heldCargo[row[2]] then loads[#loads+1]=row[2]..":"..row[15] end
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
    local getIndex=vehicleIndex(state,now)
    local players,due,retries,copies=0,{},0,{}
    local function service(ps,owner)
        if not valid(ps.Character) then
            if sessions[owner] then sessions[owner].onFootSince=nil end
            return
        end
        local s=sessions[owner]
        -- A session, and the account proven in it, belongs to one connection.
        local pc=ps:GetPlayerController()
        local controller=valid(pc) and pc:GetAddress()
        if s and s.ps and (s.ps~=ps:GetAddress() or (s.controller and controller and s.controller~=controller)) then
            guarded("logout "..owner,function() finish(owner,s,now) end)
            s=nil
        end
        if s and s.waiting and (now>=s.waiting or now<s.waiting-interval) and retries<math.ceil(players/interval) then
            retries,s=retries+1,nil
        end
        if not s then s=newSession(owner,now);sessions[owner]=s end
        s.ps,s.controller=ps:GetAddress(),controller or s.controller
        if s.locked or s.waiting or s.refused then blocked=blocked+1;return end
        local c=companyFor(state,owner)
        if seated(ps) then s.onFootSince=nil
        elseif not s.onFootSince then s.onFootSince=now end
        local partial=false
        if not s.done or resume then
            local index=getIndex()
            if index.suspended then blocked=blocked+1;return end
            partial=index.partial
            local owned=index.owners[owner] or {}
            if partial then blocked=blocked+1
            elseif now-s.joined>=12 or resume then
                if s.done or not s.deadline then s.deadline=now+resumeLimit end
                if now<s.deadline then
                    local ready=s.onFootSince and now-s.onFootSince>=5 and now-s.joined>=12
                    local a,b,d,deferred=attempt(state,ps,owner,c,s,origin,ready,now,owned)
                    present,pending,blocked=present+a,pending+b,blocked+d
                    if s.refused then return end
                    s.done=not deferred and ((b==0 and d==0) or now-s.joined>=35)
                else
                    s.done=true
                    local left=0
                    for _ in pairs(s.unresolved) do left=left+1 end
                    if left>0 then
                        report(string.format("fleet resume %s: gave up on %d vehicle(s) after %d s; "
                            .."they stay in the checkpoint for the next login",owner,left,resumeLimit))
                    end
                end
                if s.done then summarize(owner,s) end
                s.sampled=true
            else
                local player,account=identify(ps,owner,c,owned,s)
                if s.refused then blocked=blocked+1;return end
                local actors,vehicles=byId(owned,c)
                observeLinks(s,ps,actors,vehicles)
                hitch(player,account,owner,c,s,actors,vehicles,false,now,true)
            end
        end
        -- Preserve unresolved startup intents while native sync arrives.
        if (s.done or s.sampled or partial) and (not s.sampledAt or now<s.sampledAt or now-s.sampledAt>=interval) then
            due[#due+1]={ps=ps,owner=owner,company=c,session=s}
        end
    end
    local connected={}
    for i=1,#state.PlayerArray do
        guarded("player slot "..i,function()
            local ps=state.PlayerArray[i]
            if not valid(ps) or yes(ps.bIsABot) then return end
            local owner=guid(ps.CharacterGuid)
            if owner=="" then return end
            online[owner]=true
            players=players+1
            copies[owner]=(copies[owner] or 0)+1
            connected[#connected+1]={ps=ps,owner=owner}
        end)
    end
    for _,p in ipairs(connected) do
        if copies[p.owner]>1 then
            blocked=blocked+1
            announce("connection "..p.owner,"character connected twice; neither resuming nor saving until one connection is gone",now)
        else guarded("player "..p.owner,function() service(p.ps,p.owner) end) end
    end
    -- Spread sampling and disk writes over the interval, longest-waiting first.
    table.sort(due,function(a,b)
        local x,y=a.session.sampledAt or 0,b.session.sampledAt or 0
        return x<y or (x==y and a.owner<b.owner)
    end)
    for i=1,math.min(#due,math.ceil(players/interval)) do
        guarded("checkpoint "..due[i].owner,function() sample(due[i],origin,now,getIndex) end)
    end
    for owner,s in pairs(sessions) do
        if not online[owner] then
            guarded("logout "..owner,function() finish(owner,s,now) end)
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
                if not s then return end
                -- Actors and hitches can already be gone in this callback.
                finish(owner,s,os.time())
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
