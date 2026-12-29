-- Only the operator's content-addressed production module is eligible for sampling.
local root = "Z:/runtime/production-native/"
local active
local shipped = assert(package.loadlib("Z:/runtime/server/MotorTown/Binaries/Win64/ue4ss/Mods/ProductionExport/native/production.dll", "mt_production_sample"))
local sample = shipped
return function()
    local selector = io.open(root .. "active", "r")
    if not selector then
        active, sample = nil, shipped
        return sample()
    end
    local id = selector:read(65)
    selector:close()
    if not id or #id ~= 64 or not id:match("^[0-9a-f]+$") then return end
    if active ~= id then
        local nextSample = package.loadlib(root .. id .. ".dll", "mt_production_sample")
        if not nextSample then return end
        active, sample = id, nextSample
    end
    sample()
end
