<script setup lang="ts">
import {useMarketRequest} from "./session";
const request = useMarketRequest();
import type {PlanFocus} from "./supplyPlan";
import PoiThroughput from "./PoiThroughput.vue";
import RecipeBlockers from "./RecipeBlockers.vue";
import {computed, nextTick, ref, watch} from "vue";
import {processReadings, label, recipeItems, slotReading, type Snapshot, type Flow, type Node} from "./economy";

const props = defineProps<{site: Node; historyAvailable:boolean; frame?:Snapshot; active: string[]; sides: Flow[][]; cargo: string; observedAt?: number}>();
defineEmits<{plan:[focus:PlanFocus]; select: [node: Node]; highlight: [ids: string[]]; pin: [ids: string[]]}>();
const slots = computed(() => props.site.raw.Entity ? processReadings(props.site.raw.Entity) : []);
type StockSeries = {key:string; points:[number,number][]};
type StockHistory = {from:number; to:number; intervalSeconds:number; series:StockSeries[]};
const stockHistory = ref<StockHistory>();
watch([() => props.site.id, () => !!props.frame && props.historyAvailable], ([id, live], _, cleanup) => {
  stockHistory.value = undefined;
  if (!live) return;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  cleanup(() => { controller.abort(); clearTimeout(timer); });
  async function refresh() {
    try {
      const query = new URLSearchParams({kind:"poi", id, seconds:"3600"});
      const response = await request("history?" + query, {
        cache:"no-store", signal:AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      });
      if (!response.ok) throw Error();
      const frame: StockHistory = await response.json();
      if (!controller.signal.aborted && frame.to > frame.from && Array.isArray(frame.series)) stockHistory.value = frame;
    } catch {
      if (!controller.signal.aborted) stockHistory.value = undefined;
    } finally {
      if (!controller.signal.aborted) timer = setTimeout(refresh, 30000);
    }
  }
  void refresh();
}, {immediate:true});
const stockTrends = computed(() => {
  const result = new Map<string,{path:string; description:string}>();
  const frame = stockHistory.value;
  if (!frame) return result;
  for (const {key, points} of frame.series) {
    if (!/^(in|out)\//.test(key) || !points.length) continue;
    const values = points.map(p => p[1]);
    const lo = Math.min(...values), hi = Math.max(...values);
    let last = -Infinity;
    const path = points.map(([t,v]) => {
      const x = 1 + (t-frame.from)/(frame.to-frame.from)*78;
      const y = hi > lo ? 16 - (v-lo)/(hi-lo)*14 : 9;
      const move = t-last > frame.intervalSeconds*1.5;
      last = t;
      return (move ? 'M' : 'L') + x.toFixed(2) + ',' + y.toFixed(2) + (move ? 'h0.01' : '');
    }).join('');
    result.set(key, {path, description:'Stock · past hour · '+lo+'–'+hi+' units · last sample '+new Date(last*1000).toLocaleTimeString()});
  }
  return result;
});
function rateText(speed?:number, configured?:number) {
  const values = [];
  if (configured !== undefined && Number.isFinite(configured)) values.push('recipe multiplier '+Number(configured.toFixed(3))+'×');
  if (speed !== undefined && Number.isFinite(speed)) values.push('slot speed '+Number(speed.toFixed(3))+'×');
  return values.join(' · ');
}
function purpose(flow:Flow) {
  if (!flow.to.raw.Entity) return [];
  return processReadings(flow.to.raw.Entity).flatMap(({config,status})=>{
    if (!config) return [];
    const item=recipeItems(config.inputs,config.inputTypes).find(i=>i.key===flow.key);
    if (!item) return [];
    const output=recipeItems(config.outputs,config.outputTypes).map(i=>i.qty+' × '+i.name).join(' + ');
    const recipe = 'Receiver slot '+config.slot+' · '+item.qty+' × '+item.name+(output ? ' → '+output : '')+' / '+config.seconds+'s';
    return [[recipe, rateText(status?.speed, config.speedMultiplier)].filter(Boolean).join(' · ')];
  });
}
const chain = ref<HTMLElement>();
const columns = computed(() => props.sides.map((flows, side) => {
  const raw = props.site.raw;
  const stock = (side ? raw.Out : raw.In) ?? {};
  const capacity = (side ? raw.OutputCap : raw.InputCap) ?? {};
  const recipes = slots.value.flatMap(({config, slot, status}) => config ? recipeItems(
    side ? config.outputs : config.inputs, side ? config.outputTypes : config.inputTypes
  ).map(item => ({...item, slot, rate: rateText(status?.speed, config.speedMultiplier)})) : []);
  const keys = new Set([...Object.keys(stock), ...Object.keys(capacity),
    ...recipes.map(item => item.key), ...flows.map(flow => flow.key)]);
  return [...keys].filter(key => !props.cargo || props.cargo === key).map(key => ({
    key, name: recipes.find(item => item.key === key)?.name ?? label(key),
    qty: stock[key], cap: capacity[key],
    recipes: recipes.filter(item => item.key === key), trend: stockTrends.value.get((side ? "out/" : "in/") + key),
    links: flows.filter(flow => flow.key === key).map(flow => ({flow, peer: side ? flow.to : flow.from})),
  })).sort((a,b) => a.name.localeCompare(b.name));
}));
const sections = computed(() => columns.value.map(rows => {
  if (!slots.value.some(s => s.config)) return [{detail:false, rows}];
  const recipe = rows.filter(r => r.recipes.length);
  const other = rows.filter(r => !r.recipes.length);
  return [{detail:false,rows:recipe},{detail:true,rows:other}].filter(group => group.rows.length);
}));
watch(() => props.active, async ids => {
  if (!ids.length) return;
  await nextTick();
  for (const button of chain.value?.querySelectorAll<HTMLButtonElement>(".contract[data-flow-id]") ?? []) {
    if (ids.includes(button.dataset.flowId!)) {
      const group = button.closest("details");
      if (group) group.open = true;
    }
  }
});
</script>
<template>
  <article ref="chain" class="site-chain" aria-label="Site supply chain">
    <strong class="name">{{ site.name }}</strong>
    <PoiThroughput v-if="frame" :key="site.id" :history="stockHistory" :site="site"/>
    <div class="legend" aria-label="Route directions"><b>← Inbound</b><b>Outbound →</b></div>
    <div v-for="(groups, side) in sections" :key="side" class="stage" :class="side ? 'outbound' : 'inbound'">
      <section v-if="side === 0" class="process-node" aria-label="Production telemetry">
        <b>Production recipes</b>
        <small v-if="observedAt && site.raw.Entity">Game sample · {{ new Date(observedAt * 1000).toLocaleTimeString() }}</small>
        <div v-for="s in slots" :key="s.slot" class="slot">
          <strong>Slot {{ s.slot }}</strong> · {{ s.status ? slotReading(s.status) : "No status" }}
          <div v-if="s.percent !== undefined" class="progress"><progress :value="s.percent" max="100" :aria-label="'Slot '+s.slot+' progress'"/> {{ s.percent }}%</div>
          <small v-if="s.config?.speedMultiplier !== undefined">{{ rateText(undefined, s.config.speedMultiplier) }}</small>
          <small v-if="s.baseCycles">Base recipe · {{ s.baseOutput || Number(s.baseCycles.toFixed(1)) + " cycles/h" }} at 1×</small>
          <small v-if="s.status">Flags {{ s.status.flags }}</small>
          <div v-if="s.config">
            {{ recipeItems(s.config.inputs,s.config.inputTypes).map(i=>i.qty + ' × ' + i.name).join(' + ') || '∅' }}
            → {{ recipeItems(s.config.outputs,s.config.outputTypes).map(i=>i.qty + ' × ' + i.name).join(' + ') || '∅' }} · {{ s.config.seconds }}s
          </div>
          <RecipeBlockers @plan="$emit('plan',$event)" v-if="frame && observedAt && s.config" :frame="frame" :site="site.id" :config="s.config"/>
        </div>
        <small v-if="site.raw.Entity && !slots.length">No production process</small>
        <template v-if="!site.raw.Entity">
          <small v-if="!site.raw.Production?.some(Number.isFinite)">No production telemetry</small>
          <small v-for="(v,i) in site.raw.Production" :key="i">Slot {{ i+1 }} · Progress {{ v }}</small>
          <small v-for="(r,i) in site.ref?.recipes" :key="'ref'+i">Reference ·
            {{ Object.entries(r.a).map(([k,q])=>q+' × '+label(k)).join(' + ') }} →
            {{ Object.entries(r.b).map(([k,q])=>q+' × '+label(k)).join(' + ') }} · {{r.sec}}s
          </small>
        </template>
      </section>
      <b>{{ side ? '↓ Outbound' : 'Inbound ↓' }}</b>
      <small v-if="!groups.length">No reported cargo</small>
      <component v-for="group in groups" :key="String(group.detail)" :is="group.detail ? 'details' : 'div'" class="cargo-group">
        <summary v-if="group.detail">Warehouse and delivery orders · {{ group.rows.length }} cargo entries</summary>
      <div v-for="row in group.rows" :key="row.key" class="cargo-row">
        <div><strong>{{ row.name }}</strong>
          <span v-if="row.qty !== undefined || row.cap !== undefined" class="stock">
            <svg v-if="row.trend" class="spark" viewBox="0 0 80 18" role="img" :aria-label="row.name + ' · ' + row.trend.description">
              <title>{{ row.trend.description }}</title><path :d="row.trend.path" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
            </svg>
            Stock {{ row.qty ?? '—' }} / {{ row.cap ?? '—' }}
            <meter v-if="Number.isFinite(row.qty) && row.qty >= 0 && Number.isFinite(row.cap) && row.cap > 0"
              min="0" :max="row.cap" :value="Math.min(row.qty, row.cap)"
              :aria-label="row.name + (side ? ' outbound stock' : ' inbound stock')"
              :aria-valuetext="row.qty + ' of ' + row.cap" />
          </span>
        </div>
        <small v-for="r in row.recipes" :key="r.slot">Slot {{ r.slot }} · {{ side ? 'produces' : 'uses' }} {{ r.qty }} per cycle<template v-if="r.rate"> · {{ r.rate }}</template></small>
        <div v-for="{flow,peer} in row.links" :key="flow.id" class="contract-line">
        <button class="contract" :data-flow-id="flow.id"
          :class="{highlighted:active.includes(flow.id), muted:active.length && !active.includes(flow.id)}"
          @pointerenter="($event.pointerType === 'mouse') && $emit('highlight',[flow.id])" @pointerleave="$emit('highlight',[])"
          @focus="$emit('highlight',[flow.id])" @blur="$emit('highlight',[])" @click="$emit('pin',[flow.id])">
          {{ side ? 'To' : 'From' }} {{ peer.name }} · {{ flow.qty }} cargo available · {{ flow.n }} {{ flow.n === 1 ? 'contract' : 'contracts' }}
        </button>
        <button class="peer" :aria-label="'Open '+peer.name" @click="$emit('select',peer)">→</button>
        <small v-for="use in purpose(flow)" :key="use" class="purpose">{{ use }}</small>
        </div>
      </div>
      </component>
    </div>
  </article>
</template>
<style scoped>
.site-chain{display:grid;gap:8px;color:#20334b;font:13px system-ui}
.name{font-size:19px}.cargo-group summary{cursor:pointer;color:#486074;font-size:12px;padding:4px 0}
.stage,.process-node,.cargo-row{display:grid;gap:5px}
.stage{border-left:2px solid #90b8bb;padding-left:9px}
.process-node{border:1px solid #aebccd;border-radius:8px;padding:8px;margin:6px 0}
.cargo-row{padding:4px 0;border-bottom:1px solid #dae2e7}
.cargo-row>div{display:flex;justify-content:space-between;gap:6px}
.cargo-row button{font:inherit;text-align:left;color:#185263;background:#eef5f5;border:0;border-radius:4px;padding:4px}
.stock{display:inline-grid;flex:none;align-content:center;justify-items:end;gap:3px;font-variant-numeric:tabular-nums}
.spark{display:block;width:80px;height:18px;color:var(--direction);background:#f1f5f6;border-radius:3px}
.stock meter{appearance:none;display:block;width:100%;min-width:60px;height:5px;border:0;border-radius:4px;background:#dce4e9}
.stock meter::-webkit-meter-bar{height:5px;border:0;border-radius:4px;background:#dce4e9}
.stock meter::-webkit-meter-optimum-value{background:var(--direction);border-radius:4px}
.stock meter::-moz-meter-bar{background:var(--direction);border-radius:4px}
.purpose{grid-column:1 / -1;color:#536879;font-size:11px}
.legend{display:flex;gap:14px}.legend b:first-child{color:var(--inbound)}.legend b:last-child{color:var(--outbound)}
.stage.inbound{--direction:var(--inbound)}.stage.outbound{--direction:var(--outbound)}
.stage{border-left-color:var(--direction)}.cargo-row .contract{border-left:4px solid var(--direction);color:var(--direction)}.cargo-row .contract-line{display:grid;grid-template-columns:1fr 30px;gap:4px}.contract-line .peer{text-align:center}.contract.highlighted{outline:2px solid var(--direction);background:white}.contract.muted{opacity:.68}
.progress{display:flex;align-items:center;gap:6px;color:#175e56}.progress progress{height:8px;accent-color:#087d70}
small{display:block;color:#54687a}
</style>
