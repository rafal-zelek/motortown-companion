-- Resolve the release module once when ProductionExport starts.
return assert(package.loadlib("Z:/runtime/server/MotorTown/Binaries/Win64/ue4ss/Mods/ProductionExport/native/production.dll", "mt_production_sample"))
