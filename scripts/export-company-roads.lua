local function extract()
    local state=FindFirstOf("MotorTownGameState")
    if not state or not state:IsValid() or not state.Navigation or not state.Navigation:IsValid() then return false end
    local nodes=state.Navigation.GraphData.Nodes
    if #nodes<1000 then return false end
    local f=assert(io.open("Z:/tmp/ai-nav.tmp","w"))
    for i=1,#nodes do
        local n=nodes[i];local road=n.Road;local flags=-1
        if road and road:IsValid() then flags=road.RoadFlags end
        local p=n.AbsoluteLocation
        local es={}
        for j=1,#n.Edges do local e=n.Edges[j];es[j]=string.format("%d:%d",e.NodeIndex,e.Flags) end
        f:write(string.format("%d\t%.1f\t%.1f\t%.1f\t%d\t%d\t%s\n",n.NodeIndex,p.X,p.Y,p.Z,n.Flags,flags,table.concat(es,",")))
    end
    f:close()
    local statics=StaticFindObject("/Script/Engine.Default__GameplayStatics")
    local origin=statics:GetWorldOriginLocation(state)
    local file=assert(io.open("Z:/tmp/ai-points.tsv","w"))
    local system=state.Net_DeliverySystem
    for _,p in ipairs(FindAllOf("MTDeliveryPoint") or {}) do
        if p:IsValid() then
            local guid=p.DeliveryPointGuid
            local c=p.NavDestinationComponent
            local pos=c and c:IsValid() and c:K2_GetComponentLocation() or nil
            local a=p:K2_GetActorLocation()
            file:write(string.format("%08x%08x%08x%08x\t%d\t%d\t%.1f\t%.1f\t%.1f\t%.1f\t%.1f\t%.1f\n",guid.A&0xffffffff,guid.B&0xffffffff,guid.C&0xffffffff,guid.D&0xffffffff,p.Net_RuntimeFlags,p.DeliveryPointFlags,a.X+origin.X,a.Y+origin.Y,a.Z+origin.Z,pos and pos.X+origin.X or 0,pos and pos.Y+origin.Y or 0,pos and pos.Z+origin.Z or 0))
        end
    end
    file:close()
    os.rename("Z:/tmp/ai-nav.tmp","Z:/tmp/ai-nav.tsv")
    return true
end
local done=false
LoopAsync(4000,function()
 if done then return true end
 ExecuteInGameThread(function()
   if done then return end
   local ok,r=pcall(extract)
   if ok and r then done=true end
   local f=io.open("Z:/tmp/ai-result","w");f:write(tostring(ok)," ",tostring(r));f:close()
 end)
 return false
end)
