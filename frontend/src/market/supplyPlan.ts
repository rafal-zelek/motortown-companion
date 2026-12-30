import { cargoAllowlist } from "./cargoChain.ts";
import { label, recipeItems, type EntityConfig, type Snapshot } from "./economy.ts";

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
    return {from,to,key,slot,qty,order,reason:order ? 'Ready' : stock===0 ? 'Not made yet' : stock===undefined ? 'Pickup stock not reported' : 'In stock, no job offered yet'};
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
          reason:matched ? 'Ready' : 'No job offered yet'});
      }
    }
    return edges;
  }
  function chooseSource(to:string,key:string,path:Set<string>,forced?:string) {
    const choices=(producers.get(key) ?? []).filter(source=>!path.has(source.site) &&
      (!forced || source.site===forced) && allowed.allows(source.site,to,key));
    const orders=inputs(to,key);
    function cost(source:typeof choices[number]) {
      return Object.entries(source.recipe.inputs).reduce((sum,[item,qty])=>
        sum+((frame.Points[source.site].In?.[item] ?? 0)>=qty ? 0 : inputs(source.site,item).length ? 1 : 3),0);
    }
    return choices.sort((a,b)=>Number(orders.some(o=>o.From===b.site))-Number(orders.some(o=>o.From===a.site))
      || cost(a)-cost(b) || siteDistance(frame.Points[a.site],frame.Points[to])-siteDistance(frame.Points[b.site],frame.Points[to])
      || a.recipe.slot-b.recipe.slot)[0];
  }
  function expand(focus:PlanFocus) {
    const legs:PlanLeg[]=[], notes=new Set<string>();
    const root=frame.Points[focus.site]?.Entity?.configs.find(c=>c.slot===focus.slot);
    if (!root) return {legs,notes:[] as string[]};
    function trace(id:string,recipe:EntityConfig,cycles:number,path:Set<string>,requiredNow=true) {
      const p=frame.Points[id];
      const categories=categoryLegs(id,recipe);
      for (const item of recipeItems({},recipe.inputTypes)) {
        const forced=id===focus.site && focus.key===item.key ? focus.from : undefined;
        const options=categories.filter(l=>l.key===item.key && (!forced || forced===l.from))
          .sort((a,b)=>(a.order ? distance(a.order) : Infinity)-(b.order ? distance(b.order) : Infinity));
        if (options.length) legs.push({...options[0],qty:item.qty*cycles});
        else notes.add(p.Name+': '+item.name+': no known supplier.');
      }
      for (const [key,perCycle] of Object.entries(recipe.inputs)) {
        const stock=p.In?.[key];
        const required=perCycle*cycles;
        const deficit=!requiredNow ? 0 : stock===undefined ? undefined : Math.max(0,required-stock);
        const forced=id===focus.site && focus.key===key ? focus.from : undefined;
        const source=chooseSource(id,key,path,forced);
        if (!source) {notes.add(p.Name+': nobody is known to make '+label(key)+'.');continue;}
        const sourceCycles=Math.ceil(required/source.recipe.outputs[key]);
        const supply=frame.Points[source.site].Out?.[key];
        const needsProduction=deficit!==undefined && supply!==undefined && deficit>supply;
        trace(source.site,source.recipe,sourceCycles,new Set([...path,source.site]),needsProduction);
        const edge=leg(source.site,id,key,recipe.slot,deficit || required);
        if (deficit===0 || deficit===undefined) {
          edge.reason=!requiredNow ? 'Needed later in the chain' : deficit===0 ? 'Already in stock' : 'Stock not reported';
          edge.order=undefined;
        } else if (edge.order) {
          const available=Math.min(edge.order.Qty,frame.Points[source.site].Out![key]);
          if (available<deficit) notes.add(p.Name+': this job brings '+available+' of the '+deficit+' '+label(key)+' it needs.');
          edge.qty=Math.min(available,deficit);
        }
        legs.push(edge);
      }
      if (!requiredNow) return;
      for (const [key,perCycle] of Object.entries(recipe.outputs)) {
        const cap=p.OutputCap[key], stock=p.Out?.[key];
        if (cap===undefined || stock===undefined) continue;
        const qty=perCycle*cycles-(cap-stock);
        if (qty<=0) continue;
        const order=ready.find(o=>o.From===id && o.CargoKey===key);
        if (order) {
          const amount=Math.min(qty,order.Qty,stock);
          legs.push({from:id,to:order.To,key,slot:recipe.slot,qty:amount,order,reason:'Makes room',clearance:true});
          if (amount<qty) notes.add(p.Name+': '+(qty-amount)+' more '+label(key)+' must leave.');
        }
        else notes.add(p.Name+': '+qty+' '+label(key)+' must leave, but no job collects it.');
      }
    }
    trace(focus.site,root,1,new Set([focus.site]));
    return {legs,notes:[...notes]};
  }
  return {expand};
}
