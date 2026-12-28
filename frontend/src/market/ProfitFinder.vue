<script setup lang="ts">
import { companyRoadAccess } from "./companyRoads";
import { computed, ref, watch } from "vue";
import { Route, Ruler } from "@lucide/vue";
import { label, orderFlowId, pickupStock, type Snapshot } from "./economy";
import cargoBeds from "./cargoBeds.json";
import siteAccess from "./siteAccess.json";

type Order = Snapshot["Orders"][number];
type Road = [surface: string, width: number, distance: number];
const beds:Record<string,string[]>=cargoBeds;
const roads:Record<string,Road>={};
for(const [id,[surface,width,distance]] of Object.entries(siteAccess)) {
  if(typeof surface==="string" && typeof width==="number" && typeof distance==="number") roads[id]=[surface,width,distance];
}
const props = defineProps<{frame?: Snapshot; live:boolean; recipeRoutes:Set<string>; previewId?:number}>();
defineEmits<{locate:[id:string]; route:[order:Order]; preview:[order:Order]}>();
const aiRoadOnly = ref(false);
const metric = ref<"base"|"rate"|"distance">("base");
const direction = ref("desc");
const minBase = ref<number|string>(""), maxKm = ref<number|string>(""), minWidth = ref<number|string>("");
const surfaces = [...new Set(Object.values(roads).map(r=>r[0]))].sort();
const surface = ref(""), endpoint = ref("both"), onlyStock = ref(true), search = ref("");
const avoidTight=ref(false), maxClimb=ref<number|string>("");
const groupBy=ref("none"), cap=ref(25);
watch([metric,direction,minBase,maxKm,minWidth,surface,endpoint,onlyStock,search,groupBy,avoidTight,maxClimb,aiRoadOnly],()=>{cap.value=25;});
const fmt = new Intl.NumberFormat("en-GB",{maximumFractionDigits:1});
const format = (n:number|undefined) => n===undefined ? "—" : fmt.format(n);
const roadLabel = (r?:Road) => r ? r[0]+" · "+format(r[1])+" m mapped width · "+r[2]+" m from POI" : "No mapped segment within 30 m";
function roadMatches(id:string) {
  if (!surface.value && minWidth.value==="") return true;
  const r=roads[id];
  return !!r && (!surface.value || r[0]===surface.value) && (minWidth.value==="" || r[1]>=Number(minWidth.value));
}
const ranked = computed(()=>{
  const frame=props.frame;
  if (!frame) return [];
  const needle=search.value.trim().toLowerCase();
  const rows=frame.Orders.flatMap(order=>{
    if (!(order.Qty>0)) return [];
    const origin=frame.Points[order.From], destination=frame.Points[order.To];
    if (!origin || !destination) return [];
    const aiRoad=companyRoadAccess(order.From,order.To);
    if (aiRoadOnly.value && aiRoad!=="connected") return [];
    const stock=pickupStock(origin,order.CargoKey);
    const base=order.Contract?.basePayment;
    const distance=order.Distance>0 ? order.Distance/100000 : undefined;
    const rate=base!==undefined && distance!==undefined ? base/distance : undefined;
    const climb = order.ClimbCm===undefined ? undefined : order.ClimbCm/100;
    const tightPickup = origin.Entity?.tightSpace, tightDrop = destination.Entity?.tightSpace;
    if (avoidTight.value && ((endpoint.value!=="drop" && tightPickup!==false) || (endpoint.value!=="pickup" && tightDrop!==false))) return [];
    if (maxClimb.value!=="" && (climb===undefined || climb>Number(maxClimb.value))) return [];
    const name=order.CargoKey ? label(order.CargoKey) : label(order.Key);
    if ((onlyStock.value && !(stock!==undefined && stock>0)) ||
        (minBase.value!=="" && (base===undefined || base<Number(minBase.value))) ||
        (maxKm.value!=="" && (distance===undefined || distance>Number(maxKm.value))) ||
        (needle && ![origin.Name,destination.Name,name,order.Key,"#"+order.ID].some(v=>v?.toLowerCase().includes(needle)))) return [];
    if ((endpoint.value!=="drop" && !roadMatches(order.From)) || (endpoint.value!=="pickup" && !roadMatches(order.To))) return [];
    return [{order,aiRoad,name,origin:origin.Name || order.From,destination:destination.Name || order.To,stock,base,rate,distance,climb,tightPickup,tightDrop,ready:stock===undefined ? undefined : Math.min(order.Qty,stock)}];
  });
  const sign=direction.value==="desc" ? -1 : 1;
  return rows.sort((a,b)=>{
    const x=a[metric.value], y=b[metric.value];
    if(x===undefined || y===undefined) return Number(x===undefined)-Number(y===undefined) || a.order.ID-b.order.ID;
    return sign*(x-y) || a.order.ID-b.order.ID;
  });
});
const groups=computed(()=>{
  const groups=new Map<string,typeof ranked.value>();
  for (const row of ranked.value.slice(0,cap.value)) {
    const key=groupBy.value==="type" ? label(row.order.Key) : "";
    const rows=groups.get(key) ?? [];
    rows.push(row);
    groups.set(key,rows);
  }
  return groups;
});
</script>
<template>
  <section class="finder" aria-label="Profit Finder results">
    <p v-if="!live" class="status">{{ frame ? "Last server sample · live feed unavailable" : "Waiting for server orders…" }}</p>
    <div class="sort">
      <label>Rank by<select v-model="metric" aria-label="Rank by"><option value="base">Contract base quote</option><option value="rate">Base quote per km</option><option value="distance">Route distance</option></select></label>
      <label>Order<select v-model="direction" aria-label="Order"><option value="desc">{{ metric==="distance" ? "Longest first" : "Highest first" }}</option><option value="asc">{{ metric==="distance" ? "Shortest first" : "Lowest first" }}</option></select></label>
    </div>
    <details class="filters"><summary>Filters and grouping</summary>
      <label>Search<input v-model="search" type="search" placeholder="Cargo, site, contract ID"></label>
      <div class="sort"><label>Min base (cr)<input v-model="minBase" type="number" min="0" placeholder="Any"></label>
        <label>Max route (km)<input v-model="maxKm" type="number" min="0" step="any" placeholder="Any"></label></div>
      <label class="check"><input v-model="onlyStock" type="checkbox"> Only with confirmed pickup stock</label>
      <div class="sort"><label>Road surface<select v-model="surface" aria-label="Road surface"><option value="">Any</option><option v-for="s in surfaces" :key="s">{{ s }}</option></select></label>
        <label>Min mapped width (m)<input v-model="minWidth" type="number" min="0" step="any" placeholder="Any"></label></div>
      <div class="sort"><label>Check access at<select v-model="endpoint" aria-label="Check access at"><option value="both">Both endpoints</option><option value="pickup">Pickup</option><option value="drop">Drop-off</option></select></label>
        <label>Group results<select v-model="groupBy" aria-label="Group results"><option value="type">Cargo type</option><option value="none">No grouping</option></select></label></div>
      <label class="check"><input v-model="aiRoadOnly" type="checkbox"> Only two-way company AI roads</label>
      <label class="check"><input v-model="avoidTight" type="checkbox"> Only confirmed non-tight stops</label>
      <label>Max route climb (m)<input v-model="maxClimb" type="number" min="0" step="any" placeholder="Any"></label>
      <small>Access uses the nearest mapped road within 30 m of each POI. Map width is a drawing attribute. Truck clearance is unverified.</small>
    </details>
    <div class="count">{{ ranked.length }} available contracts</div>
    <small>Base quotes exclude bonuses and operating costs.</small>
    <p v-if="frame && !ranked.length">No available contracts match these filters.</p>
    <section v-for="[key,rows] in groups" :key="key">
      <h3 v-if="key">{{ key }}</h3>
      <article v-for="r in rows" :key="r.order.ID" :data-order="r.order.ID">
        <div class="order-heading"><strong>{{ r.name }}</strong><b>{{ format(r.base) }} cr base</b></div>
        <div>{{ r.origin }} → {{ r.destination }}</div>
        <small>#{{ r.order.ID }} · {{ r.distance===undefined ? 'Distance unknown' : r.distance<1 ? format(r.distance*1000)+' m' : format(r.distance)+' km' }} · {{ format(r.rate) }} base cr/km</small>
        <small>{{ r.order.Qty }} available<template v-if="r.order.Contract"> of {{ r.order.Contract.total }}</template> · {{ r.stock===undefined ? "Pickup stock unreported" : r.stock+" in stock · "+r.ready+" ready to load" }}</small>
        <div class="access" aria-label="Mapped road access">
          <span v-for="[where,id] in [['Pickup',r.order.From],['Drop-off',r.order.To]]" :key="where" :data-surface="roads[id]?.[0]" :title="where+' · '+roadLabel(roads[id])">
            <Route :size="13"/> {{where}} · {{ roads[id]?.[0] ?? 'unknown' }} <template v-if="roads[id]"><Ruler :size="12"/>{{ format(roads[id][1]) }} m</template>
          </span>
        </div>
        <small v-if="r.order.CargoKey && beds[r.order.CargoKey.toLowerCase()]">Cargo beds · {{ beds[r.order.CargoKey.toLowerCase()].join(" / ") }}</small>
        <small>Company AI road · {{ {connected:'connected both ways',blocked:'restricted approach',disconnected:'no round trip',unmapped:'stop unmapped'}[r.aiRoad] }}</small>
        <small v-if="r.climb!==undefined">Route climb · {{ format(r.climb) }} m</small>
        <small v-if="r.tightPickup || r.tightDrop">Tight maneuver · {{ [r.tightPickup ? "pickup" : "",r.tightDrop ? "drop-off" : ""].filter(Boolean).join(" and ") }}</small>
        <details><summary>Road access details</summary><small>Pickup · {{ roadLabel(roads[r.order.From]) }}</small><small>Drop-off · {{ roadLabel(roads[r.order.To]) }}</small>
          <small v-for="[where,tight] in [['Pickup',r.tightPickup],['Drop-off',r.tightDrop]]" :key="String(where)">{{where}} maneuver · {{ tight===undefined ? 'unreported' : tight ? 'tight' : 'no tight-space flag' }}</small>
        </details>
        <div class="finder-actions"><button class="preview" :aria-pressed="previewId===r.order.ID" @click="$emit('preview',r.order)">Show connection</button><button @click="$emit('locate',r.order.From)">Locate pickup</button><button @click="$emit('locate',r.order.To)">Locate drop-off</button><button v-if="recipeRoutes.has(orderFlowId(r.order))" @click="$emit('route',r.order)">Open in Supply network</button></div>
      </article>
    </section>
    <button v-if="ranked.length>cap" @click="cap+=25">Show more · {{ ranked.length-cap }} remaining</button>
  </section>
</template>
<style scoped>
.finder{display:grid;gap:8px;font:13px system-ui;color:#173347}.sort{display:grid;grid-template-columns:1fr 1fr;gap:8px}
label{display:grid;gap:2px;color:#425967;font-size:12px}.check{display:flex;gap:5px;align-items:center}
select,input:not([type=checkbox]){min-width:0;width:100%;font:inherit;border:1px solid #beced6;border-radius:6px;padding:5px}
.filters[open]{display:grid;gap:7px}.count,h3{font-weight:700;margin:3px 0}
article{border-top:1px solid #d6e0e5;padding:8px 0;display:grid;gap:4px}.order-heading{display:flex;align-items:baseline;justify-content:space-between;gap:5px}.order-heading b{color:#17665a;white-space:nowrap}small{color:#4b6170;display:block}
.access{display:flex;flex-wrap:wrap;gap:4px}.access span{display:inline-flex;align-items:center;gap:3px;padding:3px 4px;border:1px solid #ccd7dc;border-radius:4px;font-size:10px;color:#425a68}.access [data-surface=dirt],.access [data-surface=gravel],.access [data-surface=offroad]{background:#f8ecd8;color:#704d22}
.preview[aria-pressed=true]{background:#075e74;color:white}.finder-actions{display:flex;gap:4px;flex-wrap:wrap}button,summary{cursor:pointer}button{border:1px solid #b1c8cc;border-radius:6px;background:#f4faf9;color:#175956;padding:5px 8px;font:inherit}.status{color:#884813}
</style>
