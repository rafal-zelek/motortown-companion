-- Runs in its own UE4SS mod so reloading ProductionExport cannot remove the watcher.
local base = "Z:/runtime/production-export/"
local function requested()
    local file = io.open(base .. "reload-request", "r")
    if not file then return nil end
    local token = file:read(65)
    file:close()
    return token and #token == 32 and token:match("^%x+$") and token or nil
end

local seen = requested()
LoopAsync(2000, function()
    if type(RestartMod) ~= "function" then return true end
    local heartbeat = assert(io.open(base .. "reload-heartbeat", "w"))
    heartbeat:write(os.time())
    heartbeat:close()
    local nextToken = requested()
    if nextToken and nextToken ~= seen then
        seen = nextToken
        RestartMod("ProductionExport")
    end
    return false
end)
