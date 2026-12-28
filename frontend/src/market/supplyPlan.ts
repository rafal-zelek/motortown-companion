import { cargoAllowlist } from "./cargoChain";
import { recipeItems, type EntityConfig, type Snapshot } from "./economy";

type Order = Snapshot["Orders"][number];
type Point = Snapshot["Points"][string];
export interface PlanLeg {
  from:string; to:string; key:string; slot:number; qty:number;
  order?:Order; reason:string; clearance?:boolean;
}
export interface PlanFocus {site:string; slot:number; key?:string; from?:string}
const distance = (o:Order) => o.Distance > 0 ? o.Distance : Infinity;
const siteDistance = (a:Point,b:Point) => Math.hypot(a.X-b.X,a.Y-b.Y);

export function supplyPlanner(frame:Snapshot) {
  const allowed = cargoAllowlist(frame.Points);
  const sites = Object.entries(frame.Points);
  const siteIds = sites.map(([id]) => id);
  const producers = new Map<string,{site:string; recipe:EntityConfig}[]>();
  for (const [site,p] of sites) for (const recipe of p.Entity?.configs ?? []) {
    for (const [key,qty] of Object.entries(recipe.outputs)) {
      if (!(qty>0) || recipe.inputs[key]) continue; // Exclude same-SKU storage transfers.
      const list=producers.get(key) ?? [];
      list.push({site,recipe});
      producers.set(key,list);
    }
  }
  const ready = frame.Orders.filter(o => {
    const k=o.CargoKey, a=frame.Points[o.From], b=frame.Points[o.To];
    if (!k || !a || !b || !allowed.allows(o.From,o.To,k) || !(o.Qty>0) || !((a.Out?.[k] ?? 0)>0)) return false;
    const stock=b.In?.[k], capacity=b.InputCap[k];
    return stock===undefined || capacity===undefined || stock<capacity;
  }).sort((a,b)=>distance(a)-distance(b) || a.ID-b.ID);
  const inputs = (id:string,k:string) => ready.filter(o=>o.To===id && o.CargoKey===k);
  function leg(from:string,to:string,key:string,slot:number,qty:number):PlanLeg {
    const order=inputs(to,key).find(o=>o.From===from);
    const stock=frame.Points[from].Out?.[key];
    return {from,to,key,slot,qty,order,reason:order ? 'Ready' : stock===0 ? 'Awaiting production' : stock===undefined ? 'Pickup stock unknown' : 'Awaiting available order'};
  }
  // A category is one interchangeable recipe input. Keep the category on the edge;
  // require an allowed concrete SKU for the pair before showing the category.
  function categoryLegs(to:string,recipe:EntityConfig,onlyFrom?:string) {
    const edges:PlanLeg[]=[];
    if (!Object.keys(recipe.inputTypes).length) return edges;
    for (const [type,count] of Object.entries(recipe.inputTypes)) {
      if (!(count>0)) continue;
      const key=recipeItems({}, {[type]:count})[0].key;
      for (const from of onlyFrom ? [onlyFrom] : siteIds) {
        if (to===from) continue;
        const skus=allowed.category(from,to,type);
        if (!skus.length) continue;
        const matched=ready.find(o=>o.From===from && o.To===to && o.Key===key &&
          o.CargoKey && skus.includes(o.CargoKey.toLowerCase()));
        const exportsCategory=frame.Points[from].Entity?.configs.some(c=>
          c.outputTypes[type]>0 && !(c.inputTypes[type]>0));
        const exportsOrder=matched?.CargoKey && frame.Points[from].Entity?.configs.some(c=>
          c.outputs[matched.CargoKey!]>0 && !c.inputs[matched.CargoKey!]);
        if (!exportsCategory && !exportsOrder) continue;
        edges.push({from,to,key,slot:recipe.slot,qty:count,order:matched,
          reason:matched ? 'Available category order' : 'Allowed cargo dependency · awaiting order'});
      }
    }
    return edges;
  }
  function direct(site:string) {
    const rows = new Map<string,PlanLeg>();
    for (const [to,p] of sites) for (const recipe of p.Entity?.configs ?? []) {
      for (const edge of categoryLegs(to,recipe,site===to ? undefined : site))
        rows.set([edge.from,to,edge.key].join("/"),edge);
      for (const [key,qty] of Object.entries(recipe.inputs)) {
        for (const source of producers.get(key) ?? []) {
          if (!allowed.allows(source.site,to,key) || source.site===to || (site!==to && source.site!==site)) continue;
          const edge=leg(source.site,to,key,recipe.slot,qty);
          if (!edge.order) rows.set([source.site,to,key].join("/"),edge);
        }
      }
    }
    return [...rows.values()];
  }
  function expand(focus:PlanFocus) {
    const legs:PlanLeg[]=[], notes=new Set<string>();
    const root=frame.Points[focus.site]?.Entity?.configs.find(c=>c.slot===focus.slot);
    if (!root) return {legs,notes:[] as string[]};
    function trace(id:string,recipe:EntityConfig,cycles:number,path:Set<string>) {
      const p=frame.Points[id];
      const categories=categoryLegs(id,recipe);
      for (const item of recipeItems({},recipe.inputTypes)) {
        const forced=id===focus.site && focus.key===item.key ? focus.from : undefined;
        const options=categories.filter(l=>l.key===item.key && (!forced || forced===l.from))
          .sort((a,b)=>(a.order ? distance(a.order) : Infinity)-(b.order ? distance(b.order) : Infinity));
        if (options.length) legs.push({...options[0],qty:item.qty*cycles});
        else notes.add(p.Name+': '+item.name+' required; no verified supplier.');
      }
      for (const [key,perCycle] of Object.entries(recipe.inputs)) {
        const stock=p.In?.[key];
        if (stock===undefined) {notes.add(p.Name + ': input stock unknown for '+key);continue;}
        const qty=perCycle*cycles-stock;
        if (qty<=0) continue;
        const forced=id===focus.site && focus.key===key ? focus.from : undefined;
        const options=(producers.get(key) ?? []).filter(x=>allowed.allows(x.site,id,key) && x.site!==id && (!forced || x.site===forced));
        const active=inputs(id,key).find(o=>options.some(x=>x.site===o.From));
        if (active) {
          const amount=Math.min(active.Qty,frame.Points[active.From].Out![key]);
          legs.push(leg(active.From,id,key,recipe.slot,Math.min(qty,amount)));
          if (amount<qty) notes.add(p.Name+': this order covers '+amount+' of '+qty+' × '+key+'.');
          continue;
        }
        const viable=options.filter(x=>!path.has(x.site));
        const rank=(x:typeof viable[number])=>Object.entries(x.recipe.inputs).reduce((score,[k,n])=>{
          const onHand=frame.Points[x.site].In?.[k];
          return score+(onHand!==undefined && onHand>=n ? 0 : inputs(x.site,k).length ? 1 : 3);
        },0);
        viable.sort((a,b)=>rank(a)-rank(b) || siteDistance(frame.Points[a.site],p)-siteDistance(frame.Points[b.site],p) || a.recipe.slot-b.recipe.slot);
        const source=viable[0];
        if (!source) {notes.add(p.Name+': no verified upstream source for '+key);continue;}
        const supply=frame.Points[source.site].Out?.[key] ?? 0;
        const outputPerCycle=source.recipe.outputs[key] ?? 0;
        if (outputPerCycle > 0) {
          // Keep the complete production dependency visible. Current output stock
          // changes the leg status, but it does not erase the upstream recipe.
          const cycles=Math.max(1,Math.ceil(Math.max(qty-supply,qty)/outputPerCycle));
          trace(source.site,source.recipe,cycles,new Set([...path,source.site]));
        }
        legs.push(leg(source.site,id,key,recipe.slot,qty));
      }
      for (const [key,perCycle] of Object.entries(recipe.outputs)) {
        const cap=p.OutputCap[key], stock=p.Out?.[key];
        if (cap===undefined || stock===undefined) continue;
        const qty=perCycle*cycles-(cap-stock);
        if (qty<=0) continue;
        const order=ready.find(o=>o.From===id && o.CargoKey===key);
        if (order) {
          const amount=Math.min(qty,order.Qty,stock);
          legs.push({from:id,to:order.To,key,slot:recipe.slot,qty:amount,order,reason:'Clear output',clearance:true});
          if (amount<qty) notes.add(p.Name+': another pickup is needed for '+(qty-amount)+' × '+key+'.');
        }
        else notes.add(p.Name+': clear '+qty+' × '+key+'; no available collection order.');
      }
    }
    trace(focus.site,root,1,new Set([focus.site]));
    // An explicitly inspected dependency may already have sufficient input at its receiver.
    if (focus.from && focus.key && !legs.some(l=>l.from===focus.from && l.to===focus.site && l.key===focus.key)) {
      const selected=direct(focus.site).find(l=>l.from===focus.from && l.to===focus.site && l.key===focus.key && l.slot===focus.slot);
      if (selected) {
        legs.push(selected);
        notes.add('Input for the next cycle is already at the receiver.');
      }
    }
    return {legs,notes:[...notes]};
  }
  return {direct,expand};
}
