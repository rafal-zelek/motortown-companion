-- Run from dedicated with Lua 5.4 and a fresh temp directory argument.
package.path = "mod/ProductionExport/Scripts/?.lua;" .. package.path
local assert_equal = function(a,b) assert(a==b,tostring(a).." ~= "..tostring(b)) end
local temp=assert(arg[1]).."/"
local open,remove,rename=io.open,os.remove,os.rename
local function path(p) return p:gsub("^Z:/runtime/fleet%-checkpoints/",temp) end
io.open=function(p,m) return open(path(p),m) end
os.remove=function(p) return remove(path(p)) end
os.rename=function(p,q) return rename(path(p),path(q)) end
local now=1000
os.time=function() return now end
local G=function(n) return {A=n,B=0,C=0,D=0} end
local obj=function(v) v.IsValid=function() return true end;return v end
local str=function(v) return {ToString=function() return v end} end
local owner,company=G(7),G(8)
local ps=obj({CharacterGuid=owner,OwnCompanyGuid=company,Character=obj({})})
local pc=obj({PlayerState=ps})
function ps:GetPlayerController() return pc end
function ps:GetAddress() return 7 end
local class=obj({GetFName=function() return str('CaravanTrailer_C') end})
local function vehicle(id,co)
    return obj({Net_VehicleId=id,Net_OwnerCompanyGuid=G(co),Net_OwnerCharacterId={CharacterGuid=owner,UniqueNetId=str("steam7")},
        GetAddress=function() return id end,CargoSpaces={},Net_Seats={},GetClass=function() return class end,
        K2_GetActorLocation=function() return {X=50,Y=20,Z=15} end,
        K2_GetActorRotation=function() return {Pitch=0,Yaw=88,Roll=0} end})
end
local actor,camper=vehicle(11,8),vehicle(12,0)
local point={PointGuid=G(22),RouteFlags=0,LoadDestinationGuid=G(0),LoadCargoKeys={},
    UnloadCargoKeys={},ExcludedLoadCargoKeys={},ExcludedLoadDestinationGuids={}}
local route={Guid=G(9),RouteName=str("Log supply"),DeliveryPoints={point}}
local v={VehicleId=11,VehicleActor=actor,VehicleState=2,VehicleKey=str('Truck'),Setting={RouteGuid=route.Guid},RoutePointIndex=1}
local c={Guid=company,OwnerPC=pc,OwnerCharacterId={CharacterGuid=owner,UniqueNetId=str("steam7")},TruckRoutes={route},BusRoutes={},Vehicles={v}}
local state=obj({Net_WorldGuid=G(10),PlayerArray={ps},Net_CompanySystem=obj({Server_Companies={c}}),Vehicles={actor,camper}})
function FindFirstOf() return state end
function StaticFindObject() return {GetWorldOriginLocation=function() return {X=100,Y=200,Z=300} end} end
local handoffs,spawns=0,0
function pc:ServerHandoverToCompanyAI(a) assert_equal(a,actor);handoffs=handoffs+1;v.VehicleState=2 end
function pc:ClientSpawnVehicle(id,pos,rot,cost,who)
    assert_equal(id,12);assert_equal(pos.X,50);assert_equal(rot.Yaw,88);assert_equal(cost,0);assert_equal(who.CharacterGuid.A,7)
    spawns=spawns+1;state.Vehicles[2]=camper
end
local function load() package.loaded.Checkpoint=nil;return require("Checkpoint").tick end
local function resume()
    local f=assert(io.open(temp.."resume-request","w"));f:write(string.rep("a",32)," ",now+5);f:close()
end
local tick=load()
tick()
-- Disconnect drops game actors; prior all-online sample survives to another process.
state.PlayerArray={};state.Vehicles={};tick()
state.PlayerArray={ps};state.Vehicles={actor};v.VehicleState=1;tick=load();tick()
ps.Character.Net_Seat=obj({})
now=now+13;tick();assert_equal(spawns,0)
resume();tick();assert_equal(spawns,0)
now=now+65;tick();assert_equal(spawns,0)
ps.Character.Net_Seat=nil;tick();assert_equal(spawns,0)
now=now+5;tick()
assert_equal(handoffs,1);assert_equal(spawns,1);tick();assert_equal(handoffs,1);assert_equal(spawns,1)
state.PlayerArray={};tick()
-- Native route edit on another server changes one exclusion only.
point.ExcludedLoadDestinationGuids={G(23)};v.VehicleState=1
state.PlayerArray={ps};tick=load();tick();now=now+13;tick()
assert_equal(handoffs,1)
-- Without a company, use the actual controller plus character/account from the
-- official authenticated player list. Actor absence alone cannot authorize spawn.
state.PlayerArray={};tick()
state.Net_WorldGuid=G(42);state.PlayerArray={ps};state.Vehicles={camper}
state.Net_CompanySystem.Server_Companies={}
tick();state.PlayerArray={};tick()
state.PlayerArray={ps};state.Vehicles={};tick=load();tick();now=now+13;tick()
assert_equal(spawns,1)
local ident=assert(io.open(temp.."identities","w"))
ident:write(now,"\n00000007000000000000000000000000 steam7\n");ident:close()
tick();assert_equal(spawns,2)
-- A different world must not import the first world's worker or camper.
state.Net_WorldGuid=G(77);state.Vehicles={actor};tick();now=now+18;tick()
assert_equal(handoffs,1);assert_equal(spawns,2)
-- A seated reconnect with a whole fleet: one trailer comes back natively,
-- the remaining two wait through a long drive and a second seat change.
local first,second,third=vehicle(71,0),vehicle(72,0),vehicle(73,0)
state.Net_WorldGuid=G(98);state.Net_CompanySystem.Server_Companies={c}
state.PlayerArray={ps};state.Vehicles={first,second,third};tick=load();tick()
state.PlayerArray={};tick()
state.PlayerArray={ps};state.Vehicles={first};ps.Character.Net_Seat=obj({})
tick=load();tick();now=now+90;tick()
local restored={}
function pc:ClientSpawnVehicle(id)
    assert(not ps.Character.Net_Seat);assert(id~=71);assert(not restored[id])
    restored[id]=true;table.insert(state.Vehicles,id==72 and second or third)
end
ps.Character.Net_Seat=nil;tick();now=now+5;tick()
assert(restored[72] and not restored[73])
ps.Character.Net_Seat=obj({});now=now+20;tick();assert(not restored[73])
ps.Character.Net_Seat=nil;tick();now=now+5;tick();assert(restored[73])
now=now+5;tick()
-- On-foot logout and native respawn: no spawn request is required for re-hitching.
local saves,hitches,loads=0,0,0
function pc:ClientSaveVehicles() saves=saves+1 end
function pc:ServerAttachTrailer(t,a) assert_equal(t,first);assert_equal(a,second);a.Net_Tractor=t;hitches=hitches+1 end
local cargo=obj({Net_DeliveryId=123,Net_CargoKey=str("ToyBoxes"),GetAddress=function() return 66 end,
    GetFullName=function() return "Cargo Test_66" end,GetAttachParentActor=function() return nil end,
    K2_GetActorLocation=first.K2_GetActorLocation,Net_LastValidCarrierVehicle=second})
local space=obj({Net_Cargos={cargo},Net_DroppedCargos={}})
function pc:ServerLoadCargo(a,slot) assert_equal(a,cargo);assert_equal(slot,space);space.Net_Cargos={cargo};loads=loads+1 end
state.Net_DeliverySystem=obj({Deliveries={{ID=123,Server_Cargos={cargo}}}})
state.Net_WorldGuid=G(96);state.Vehicles={first,second};second.Net_Tractor=first
second.CargoSpaces={space};tick();assert_equal(saves,1)
state.PlayerArray={};tick()
state.PlayerArray={ps};second.Net_Tractor=nil;space.Net_Cargos={};tick()
now=now+13;tick();assert_equal(hitches,1);assert_equal(loads,1);tick();assert_equal(loads,1)
-- A drivable model can seat its owner. Missing motorhomes must not auto-spawn.
state.Net_WorldGuid=G(97)
local motorhome=vehicle(81,0)
function motorhome:GetClass() return obj({GetFName=function() return str("Motorhome") end}) end
state.Vehicles={motorhome};tick()
state.PlayerArray={};tick()
state.PlayerArray={ps};state.Vehicles={};tick=load();tick()
function pc:ClientSpawnVehicle() error("attempted unattended motorhome spawn") end
now=now+15;tick();resume();tick()
-- Losing the current generation midway through a write preserves its predecessor.
local store=require("CheckpointStore")
local rows,save=store(temp,"testworld","owner")
local item={"personal","12","Camper","","","","-1","1","2","3","0,0,0","","owner","steam7"}
save({item});save({})
local file=assert(io.open(temp.."fleet-testworld-owner-0","w"))
file:write("v2\t2\n");file:close()
rows=store(temp,"testworld","owner");assert_equal(#rows,1);assert_equal(rows[1][3],"Camper")
print("checkpoint RPC, native conflict, namespace, duplicate and torn-write tests passed")
