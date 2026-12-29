-- Resolve the release module once when ProductionExport starts.
local context = rawget(_G, "mtmod_context")
local path = context and (context.mod_root .. "/native/production.dll")
    or "Z:/runtime/server/MotorTown/Binaries/Win64/ue4ss/Mods/ProductionExport/native/production.dll"
return assert(package.loadlib(path, "mt_production_sample"))
