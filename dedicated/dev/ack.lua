-- Acknowledge only after the exporter has registered its hook and both samplers.
local request = io.open("Z:/runtime/production-export/reload-request", "r")
if registered and request then
    local token = request:read(65)
    request:close()
    if token and #token == 32 and token:match("^%x+$") then
        local ack = assert(io.open("Z:/runtime/production-export/reload-loaded", "w"))
        ack:write(token)
        ack:close()
    end
end
