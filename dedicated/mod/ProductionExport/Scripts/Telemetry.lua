-- Production, shipping and cargo-reward exports. Gated by features.telemetry.
local _, root = require("Context")()
local log = require("Log")
local World = require("World")
local guid = World.guid
local dir = root .. "/"

local function cargo(map, named)
    local items = {}
    map:ForEach(function(k, v)
        local key = k:get()
        if named then key = key:ToString() end
        items[#items+1] = tostring(key) .. "=" .. tostring(v:get())
    end)
    table.sort(items)
    return table.concat(items,",")
end
local epoch = 0

local function safeText(value)
    return World.clean(value:ToString())
end

-- Keep only cargo-reward amounts; do not export player identifiers or chat.
local receiptsPath = dir .. "cargo-rewards.tsv"
local function appendReward(line)
    local f = assert(io.open(receiptsPath, "a"))
    if f:seek("end") > 524288 then
        f:close()
        os.remove(receiptsPath .. ".previous")
        assert(os.rename(receiptsPath, receiptsPath .. ".previous"))
        f = assert(io.open(receiptsPath, "a"))
    end
    f:write(line)
    f:close()
end
local function recordReward(_, param)
    local reward = param:get()
    if reward.TransactionType ~= 1 then return end
    local amounts = {}
    for i=1,#reward.RewardEntries do
        local entry = reward.RewardEntries[i]
        if entry.bShowMoney then amounts[#amounts+1] = tostring(entry.Money) end
    end
    if #amounts == 0 then return end
    log.export("cargo rewards", function() appendReward(os.time() .. "\t" .. table.concat(amounts, ",") .. "\n") end)
end

local function pointGuid(actor, fallback)
    return guid(actor and actor:IsValid() and actor.DeliveryPointGuid or fallback)
end

local function shipping(state, system)
    local rows = {}
    local function row(...)
        rows[#rows+1] = table.concat({...}, "\t")
    end
    for i=1,#system.Deliveries do
        local job = system.Deliveries[i]
        local companyAiLoaded = false
        for n=1,#(job.Server_Cargos or {}) do
            local cargo = job.Server_Cargos[n]
            if cargo and cargo:IsValid() and cargo.Net_DeliveryId == job.ID and cargo.Net_CargoKey:ToString() == job.CargoKey:ToString() and (cargo.Net_CargoActorFlags & 4) ~= 0 then
                companyAiLoaded = true
                break
            end
        end
        row("order", job.ID, pointGuid(job.SenderPoint, job.SenderPointGuid), pointGuid(job.ReceiverPoint, job.ReceiverPointGuid),
            safeText(job.CargoKey), job.PathDistance, job.RegisteredTimeSeconds, job.ExpiresAtServerTimeSeconds,
            companyAiLoaded and "company-ai-loaded" or "",
            job.PathClimbHeight >= 0 and ("climbCm=" .. job.PathClimbHeight) or "")
    end
    local companies = state.Net_CompanySystem
    if companies and companies:IsValid() then
        row("companies", #companies.Server_Companies)
        for i=1,#companies.Server_Companies do
            local company = companies.Server_Companies[i]
            local companyId = guid(company.Guid)
            row("company", companyId, safeText(company.Settings.Name))
            for n=1,#company.MoneyTransactions do
                local tx = company.MoneyTransactions[n]
                if tx.TransactionType == 1 then
                    row("delivery", companyId, tx.SeqId, tx.Money)
                end
            end
        end
    end
    log.export("shipping", function()
        log.write(dir .. "shipping-" .. (epoch%2) .. ".tsv", "w",
            "time\t", os.time(), "\n", table.concat(rows,"\n"), "\nend\t", epoch, "\n")
    end)
end

local function production(system)
    local rows = {}
    for i=1,#system.DeliveryPoints do
        local p = system.DeliveryPoints[i]
        if p and p:IsValid() then
            local id=guid(p.DeliveryPointGuid)
            rows[#rows+1]=table.concat({"site",id,#p.ProductionConfigs,#p.Net_ProductionStatuses,
                (p.DeliveryPointFlags & 8) ~= 0 and "tight=1" or "tight=0"},"\t")
            for n=1,#p.ProductionConfigs do
                local c=p.ProductionConfigs[n]
                rows[#rows+1]=table.concat({"config",id,n,c.ProductionTimeSeconds,cargo(c.InputCargos,true),cargo(c.InputCargoTypes,false),cargo(c.OutputCargos,true),cargo(c.OutputCargoTypes,false),tostring(c.ProductionSpeedMultiplier or "")},"\t")
            end
            for n=1,#p.Net_ProductionStatuses do
                local s=p.Net_ProductionStatuses[n]
                rows[#rows+1]=table.concat({"status",id,n,s.Progress,s.ProductionSpeedMultiplier,s.ProductionFlags},"\t")
            end
        end
    end
    log.export("production", function()
        log.write(dir .. "production-" .. (epoch%2) .. ".tsv", "w",
            "time\t", os.time(), "\n", table.concat(rows,"\n"), "\nend\t", epoch, "\n")
    end)
end

local function read()
    local state = FindFirstOf("MotorTownGameState")
    if not state or not state:IsValid() then return end
    local system = state.Net_DeliverySystem
    if not system or not system:IsValid() then return end
    epoch = epoch + 1
    log.guarded("production sample", production, system)
    log.guarded("shipping sample", shipping, state, system)
end

local function start()
    LoopInGameThreadWithDelay(10000, function() log.guarded("telemetry", read) end)
    local registered, reason = pcall(RegisterHook, "/Script/MotorTown.MotorTownPlayerController:ClientGiveReward",
        function(pc, reward) log.guarded("cargo reward", recordReward, pc, reward) end)
    log.note(registered and "cargo reward observer registered" or reason)
end

return {start=start}
