local runtime = rawget(_G, "mtmod_context") and mtmod_context.runtime_root or "Z:/runtime"
local base = runtime .. "/production-export/production-"
local function note(msg)
    local f = assert(io.open(base .. "probe.log", "a"))
    f:write(os.time(), " ", tostring(msg), "\n")
    f:close()
end
note("start")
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
local function guid(g)
    return string.format("%08X%08X%08X%08X",g.A & 0xffffffff,g.B & 0xffffffff,g.C & 0xffffffff,g.D & 0xffffffff)
end

local function safeText(value)
    return (value:ToString():gsub("[%c]", " "))
end

-- Keep only cargo-reward amounts; do not export player identifiers or chat.
local receiptsPath = runtime .. "/production-export/cargo-rewards.tsv"
local function recordReward(_, param)
    local reward = param:get()
    if reward.TransactionType ~= 1 then return end
    local amounts = {}
    for i=1,#reward.RewardEntries do
        local entry = reward.RewardEntries[i]
        if entry.bShowMoney then amounts[#amounts+1] = tostring(entry.Money) end
    end
    if #amounts == 0 then return end
    local f = assert(io.open(receiptsPath, "a"))
    if f:seek("end") > 524288 then
        f:close()
        os.remove(receiptsPath .. ".previous")
        assert(os.rename(receiptsPath, receiptsPath .. ".previous"))
        f = assert(io.open(receiptsPath, "a"))
    end
    f:write(os.time(), "\t", table.concat(amounts, ","), "\n")
    f:close()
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
    local f = assert(io.open(runtime .. "/production-export/shipping-" .. (epoch%2) .. ".tsv", "w"))
    f:write("time\t", os.time(), "\n", table.concat(rows,"\n"), "\nend\t",epoch,"\n")
    f:close()
end

local nativeSample = require("NativeProduction")

local function read()
    local state = FindFirstOf("MotorTownGameState")
    if not state or not state:IsValid() then return end
    local system = state.Net_DeliverySystem
    if not system or not system:IsValid() then return end
    local rows = {}
    for i=1,#system.DeliveryPoints do
        local p = system.DeliveryPoints[i]
        if p and p:IsValid() then
            local g=p.DeliveryPointGuid
            local id=string.format("%08X%08X%08X%08X",g.A & 0xffffffff,g.B & 0xffffffff,g.C & 0xffffffff,g.D & 0xffffffff)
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
    epoch=epoch+1
    local f=assert(io.open(base .. (epoch%2) .. ".tsv","w"))
    f:write("time\t",os.time(),"\n",table.concat(rows,"\n"),"\nend\t",epoch,"\n")
    f:close()
    nativeSample()
    shipping(state, system)
end
LoopInGameThreadWithDelay(10000,function()
    local ok,err=pcall(read)
    if not ok then note(err) end
end)

local registered, reason = pcall(RegisterHook, "/Script/MotorTown.MotorTownPlayerController:ClientGiveReward",
    function(pc, reward)
        local ok, err = pcall(recordReward, pc, reward)
        if not ok then note(err) end
    end)
note(registered and "cargo reward observer registered" or reason)

require("Drivers")(note)
local context = rawget(_G, "mtmod_context")
local resume = context and context.features.resume == true
    or (not context and os.getenv("MT_ENABLE_RESUME") == "1")
if resume then require("Checkpoint").start(note) end
