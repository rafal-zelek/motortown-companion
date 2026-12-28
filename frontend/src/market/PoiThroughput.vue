<script setup lang="ts">
import { computed, ref } from "vue";
import { label, type Node } from "./economy";

type Sample = [number, number];
type History = {from:number; to:number; intervalSeconds:number; series:{key:string; points:Sample[]}[]};
const props = defineProps<{history?:History; site:Node}>();
const picked = ref("");
const options = computed(() => {
  const keys = new Map<string,string>();
  for (const recipe of props.site.raw.Entity?.configs ?? []) {
    keys.set("progress/"+recipe.slot, "Production progress · slot "+recipe.slot);
    for (const [prefix, bins] of [["in",recipe.inputs],["out",recipe.outputs]] as const) {
      for (const sku of Object.keys(bins)) keys.set(prefix+"/"+sku, (prefix==="in" ? "Input" : "Output")+" stock · "+label(sku));
    }
  }
  for (const s of props.history?.series ?? []) {
    if (!keys.has(s.key) && /^(in|out)\//.test(s.key)) {
      keys.set(s.key,(s.key.startsWith("in/") ? "Input" : "Output")+" stock · "+label(s.key.slice(s.key.indexOf("/")+1)));
    }
  }
  return keys;
});
const metric = computed(()=>options.value.has(picked.value) ? picked.value : [...options.value.keys()][0]);
const progress = computed(()=>metric.value?.startsWith("progress/"));
const chart = computed(()=>{
  const h=props.history;
  const points=h?.series.find(s=>s.key===metric.value)?.points;
  if (!h || !points?.length) return;
  if (progress.value) {
    let last=-Infinity;
    const path=points.map(([t,v])=>{
      const move=t-last>h.intervalSeconds*2.5;
      last=t;
      return (move?"M":"L")+(240*(t-h.from)/(h.to-h.from)).toFixed(2)+","+(48-.46*v).toFixed(2)+(move?"h0.1":"");
    }).join("");
    return {path,baseline:48,axis:"100% / 0%",summary:"Last sample · "+Math.round(points[points.length-1][1])+"%"};
  }
  // Estimate net stock movement over observed time. A gap never becomes a zero.
  const bins=Array.from({length:12},()=>({seconds:0,delta:0}));
  for (let i=1;i<points.length;i++) {
    const [t,v]=points[i], [prev,old]=points[i-1];
    const dt=t-prev;
    if (dt<=0 || dt>h.intervalSeconds*2.5) continue;
    const idx=Math.min(11,Math.floor((t-h.from)/300));
    if (idx<0 || prev<h.from+idx*300) continue;
    bins[idx].seconds+=dt;
    bins[idx].delta+=v-old;
  }
  const rates=bins.map(b=>b.seconds>=240 ? b.delta*3600/b.seconds : undefined);
  const known=rates.filter((v):v is number=>v!==undefined);
  if (!known.length) return;
  const scale=Math.max(1,...known.map(Math.abs));
  const path=rates.map((v,i)=>v===undefined ? "" : "M"+(i*20+10)+",25v"+(v===0 ? -0.8 : -22*v/scale)).join("");
  const latest=rates[11];
  return {path,baseline:25,axis:"±"+Number(scale.toFixed(1))+" units/h",summary:"Latest 5 min · "+(latest===undefined ? "—" : (latest>0?"+":"")+Number(latest.toFixed(1))+" units/h")};
});
</script>
<template>
  <section class="throughput" aria-label="POI activity history">
    <strong>POI activity · past hour</strong>
    <select v-if="options.size" aria-label="POI activity metric" :value="metric" @change="picked=($event.target as HTMLSelectElement).value">
      <option v-for="[key,name] in options" :key="key" :value="key">{{ name }}</option>
    </select>
    <template v-if="chart">
      <span>{{chart.summary}} · scale {{chart.axis}}</span>
      <svg viewBox="0 0 240 50" preserveAspectRatio="none" role="img" :aria-label="progress ? 'Sampled cycle progress' : 'Net stock change per hour in five-minute intervals'">
        <path :d="'M0,'+chart.baseline+'h240'" stroke="#c1cdd1"/>
        <path :d="chart.path" fill="none" stroke="#087568" :stroke-width="progress ? 1.6 : 12"/>
      </svg>
      <div class="times"><span>−60 min</span><span>Now</span></div>
      <small>{{progress ? 'Cycle progress · 0–100%' : 'Net stock change · 5-minute bars · gaps indicate missing coverage'}}</small>
    </template>
    <span v-else>— · Insufficient samples</span>
    <small>Completed deliveries by AI or player and actual units produced are unavailable per POI.</small>
  </section>
</template>
<style scoped>
.throughput{display:grid;gap:4px;padding:8px;border:1px solid #c9dade;border-radius:6px;color:#234957;font-size:12px}.times{display:flex;justify-content:space-between;color:#516573;font-size:10px}.throughput select{min-width:0;width:100%;font:inherit;padding:4px}.throughput svg{width:100%;height:44px;background:#f1f7f6}.throughput small{color:#516573}
</style>
