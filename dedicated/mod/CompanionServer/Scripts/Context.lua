-- The only source of settings and of the data directory: the Federation host.
-- Runtime files go directly into it; the mod cannot create subdirectories.
-- Defaults live in creator-release.toml, never here.
return function()
    local context = rawget(_G, "mtmod_context")
    assert(type(context) == "table" and type(context.features) == "table" and type(context.config) == "table"
        and type(context.data_root) == "string",
        "mtmod_context is missing or incomplete; this mod runs only under the MotorTown Mod Federation host")
    return context, context.data_root
end
