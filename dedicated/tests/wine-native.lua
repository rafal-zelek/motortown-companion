local flavor, shipped, digest, candidate = table.unpack(arg)
local sampler = dofile("Z:/runtime/server/MotorTown/Binaries/Win64/ue4ss/Mods/ProductionExport/Scripts/NativeProduction.lua")
local selector = "Z:/runtime/production-native/active"
local output = "Z:/runtime/production-export/native-sample.json"
local process
local function check(build)
    os.remove(output)
    sampler()
    local f = assert(io.open(output))
    local sample = f:read("*a")
    f:close()
    assert(sample:find('"build":"' .. build .. '"', 1, true))
    assert(sample:find('"inProgressSlots":1', 1, true))
    local pid = assert(sample:match('"processId":(%d+)'))
    assert(not process or process == pid)
    process = pid
end
os.remove(selector)
check(shipped)
local f = assert(io.open(selector, "w"))
f:write(digest)
f:close()
check(flavor == "dev" and candidate or shipped)
os.remove(selector)
check(shipped)
print(flavor, "DLL sampler, attempted replacement and rollback, process", process)
