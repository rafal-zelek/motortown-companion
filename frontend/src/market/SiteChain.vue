<script setup lang="ts">
import type {PlanFocus} from "./supplyPlan";
import RecipeBlockers from "./RecipeBlockers.vue";
import {computed, nextTick, ref, watch} from "vue";
import {processReadings, label, recipeItems, slotReading, type Snapshot, type Flow, type Node} from "./economy";

const props = defineProps<{site: Node; frame?:Snapshot; active: string[]; sides: Flow[][]; cargo: string; observedAt?: number}>();
defineEmits<{plan:[focus:PlanFocus]; select: [node: Node]; highlight: [ids: string[]]; pin: [ids: string[]]}>();
const slots = computed(() => props.site.raw.Entity ? processReadings(props.site.raw.Entity) : []);
const cargoTypes = ["None","Courier Package","Box","Pallet","Final Product","Sand","Stone","Coal","Concrete","Container","Log","Wood","Garbage","Furniture","Food","Military Supply"];
function categoryIndex(key:string) {
  const match = /^Cargo type · (.+)$/.exec(key);
  return match ? cargoTypes.indexOf(match[1]) : -1;
}
function cycleAmount(node:Node | undefined, key:string, input:boolean) {
  if (!node?.raw.Entity) return 0;
  const type = categoryIndex(key);
  return node.raw.Entity.configs.reduce((sum, config) =>
    sum + Object.entries(input ? config.inputs : config.outputs).reduce((n,[k,q]) => n + (k === key ? q : 0), 0)
    + Object.entries(input ? config.inputTypes : config.outputTypes).reduce((n,[k,q]) => n + (Number(k) === type ? q : 0), 0), 0);
}
function purpose(flow:Flow, side:number) {
  const receiver = flow.to;
  const used = cycleAmount(receiver, flow.key, true);
  if (side === 0) return used ? `Receiver uses ${used}/cycle` : "Receiver use not reported";
  const produced = cycleAmount(flow.from, flow.key, false);
  const share = produced > 0 && used > 0 ? ` · ${Math.round(used / produced * 100)}% of source output` : "";
  return used ? `Receiver uses ${used}/cycle${share}` : "Receiver use not reported";
}
const chain = ref<HTMLElement>();
const columns = computed(() => props.sides.map((flows, side) => {
  const raw = props.site.raw;
  const stock = (side ? raw.Out : raw.In) ?? {};
  const capacity = (side ? raw.OutputCap : raw.InputCap) ?? {};
  const recipes = slots.value.flatMap(({config,slot}) => config ? recipeItems(
    side ? config.outputs : config.inputs, side ? config.outputTypes : config.inputTypes).map(item=>({...item, slot})) : []);
  const keys = new Set([...Object.keys(stock), ...Object.keys(capacity),
    ...recipes.map(item => item.key), ...flows.map(flow => flow.key)]);
  return [...keys].filter(key => !props.cargo || props.cargo === key).map(key => ({
    key, name: recipes.find(item => item.key === key)?.name ?? label(key),
    qty: stock[key], cap: capacity[key],
    recipes: recipes.filter(item => item.key === key),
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
    <div class="legend" aria-label="Route directions"><b>← Inbound</b><b>Outbound →</b></div>
    <div v-for="(groups, side) in sections" :key="side" class="stage" :class="side ? 'outbound' : 'inbound'">
      <section v-if="side === 0" class="process-node" aria-label="Production telemetry">
        <b>Production recipes</b>
        <small v-if="observedAt && site.raw.Entity">Game sample · {{ new Date(observedAt * 1000).toLocaleTimeString() }}</small>
        <div v-for="s in slots" :key="s.slot" class="slot">
          <strong>Slot {{ s.slot }}</strong> · {{ s.status ? slotReading(s.status) : "No status" }}
          <div v-if="s.percent !== undefined" class="progress"><progress :value="s.percent" max="100" :aria-label="'Slot '+s.slot+' progress'"/> {{ s.percent }}%</div>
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
            Stock {{ row.qty ?? '—' }} / {{ row.cap ?? '—' }}
            <meter v-if="Number.isFinite(row.qty) && row.qty >= 0 && Number.isFinite(row.cap) && row.cap > 0"
              min="0" :max="row.cap" :value="Math.min(row.qty, row.cap)"
              :aria-label="row.name + (side ? ' outbound stock' : ' inbound stock')"
              :aria-valuetext="row.qty + ' of ' + row.cap" />
          </span>
        </div>
        <small v-for="r in row.recipes" :key="r.slot">Slot {{ r.slot }} · {{ side ? 'produces' : 'uses' }} {{ r.qty }} per cycle</small>
        <div v-for="{flow,peer} in row.links" :key="flow.id" class="contract-line">
        <button class="contract" :data-flow-id="flow.id"
          :class="{highlighted:active.includes(flow.id), muted:active.length && !active.includes(flow.id)}"
          @pointerenter="($event.pointerType === 'mouse') && $emit('highlight',[flow.id])" @pointerleave="$emit('highlight',[])"
          @focus="$emit('highlight',[flow.id])" @blur="$emit('highlight',[])" @click="$emit('pin',[flow.id])">
          {{ side ? 'To' : 'From' }} {{ peer.name }} · {{ flow.qty }} cargo available · {{ flow.n }} {{ flow.n === 1 ? 'contract' : 'contracts' }}
        </button>
        <small class="purpose">{{ purpose(flow, side) }}</small>
        <button class="peer" :aria-label="'Open '+peer.name" @click="$emit('select',peer)">→</button>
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
