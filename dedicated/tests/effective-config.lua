-- Exercise the shipped Drivers module, including a non-default float32 boundary.
local scripts = assert(arg[1]) .. "/Scripts/"
local function find(fn, wanted, seen)
    seen = seen or {}
    if seen[fn] then return end
    seen[fn] = true
    for n=1,100 do
        local name, value = debug.getupvalue(fn, n)
        if not name then break end
        if name == wanted then return value end
        if type(value) == "function" then
            local found = find(value, wanted, seen)
            if found then return found end
        end
    end
end
local function valid(obj) obj.IsValid = function() return true end; return obj end
local owner = {A=1,B=2,C=3,D=4}
local requests = 0
local pc = valid({PlayerState=valid({CharacterGuid=owner}),
    ServerMaintenanceCompanyVehicle=function() requests=requests+1 end})
local company = {OwnerPC=pc, OwnerCharacterId={CharacterGuid=owner}, Guid={}}
local entry = {VehicleId=1}
local function load(threshold)
    mtmod_context = {features={resume=false,auto_repair=true},
        config={auto_repair={threshold=threshold}},runtime_root="Z:/runtime"}
    return assert(find(dofile(scripts .. "Drivers.lua"), "serviceCompanyVehicle"))
end
local service = load(0.2)
local vehicle = {NetLC_VehicleState={Condition=0.15}}
service(company,entry,vehicle,"test",function() end)
assert(requests == 1, "non-default threshold was not consumed")
service(company,entry,vehicle,"test",function() end)
assert(requests == 1, "duplicate request in one low-condition episode")
vehicle.NetLC_VehicleState.Condition=0.3
service(company,entry,vehicle,"test",function() end)
vehicle.NetLC_VehicleState.Condition=string.unpack("f",string.pack("f",0.2))
service(company,entry,vehicle,"test",function() end)
assert(requests == 2, "float32 threshold boundary excluded")
service = load(0.1) -- Fresh context must not retain the old threshold or pending state.
vehicle.NetLC_VehicleState.Condition=0.15
service(company,entry,vehicle,"test",function() end)
assert(requests == 2, "previous context threshold leaked")
vehicle.NetLC_VehicleState.Condition=0.05
service(company,entry,vehicle,"test",function() end)
assert(requests == 3, "fresh context retained pending state")
mtmod_context=nil
print("Effective threshold, float32 boundary and fresh module context passed")
