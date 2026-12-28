<script setup lang="ts">
import { computed } from "vue";
import { label, type EntityConfig, type Snapshot } from "./economy";

type Order = Snapshot["Orders"][number];
const props = defineProps<{ frame:Snapshot; site:string; config:EntityConfig }>();
const point = computed(() => props.frame.Points[props.site]);
const missing = computed(() => Object.entries(props.config.inputs).flatMap(([key,required]) => {
  const stock = point.value?.In?.[key];
  return stock !== undefined && stock < required ? [{key,qty:required-stock}] : [];
}));
const blocked = computed(() => Object.entries(props.config.outputs).flatMap(([key,qty]) => {
  const stock = point.value?.Out?.[key], cap = point.value?.OutputCap[key];
  return stock !== undefined && cap !== undefined && cap-stock < qty ? [{key,stock,cap,space:qty-(cap-stock)}] : [];
}));
// Follow only named recipe ingredients. Search a layer at a time for the closest
// production dependency with an available shipment; cycles cannot revisit a site/SKU.
function supplying(site:string, key:string) {
  let frontier = [{site,key}];
  const visited = new Set<string>();
  while (frontier.length) {
    const next:typeof frontier = [], orders = new Map<number,Order>();
    for (const need of frontier) {
      const pair = need.site + "/" + need.key;
      if (visited.has(pair)) continue;
      visited.add(pair);
      for (const o of available.value) if (o.To===need.site && o.CargoKey===need.key) orders.set(o.ID,o);
      for (const [id,p] of Object.entries(props.frame.Points)) {
        if (id===need.site || (p.Out?.[need.key] ?? Infinity)>0) continue;
        for (const recipe of p.Entity?.configs ?? []) {
          if (!(recipe.outputs[need.key]>0)) continue;
          for (const [input,count] of Object.entries(recipe.inputs)) {
            const stock=p.In?.[input];
            if (input!==need.key && stock!==undefined && stock<count) next.push({site:id,key:input});
          }
        }
      }
    }
    if (orders.size) return [...orders.values()].sort(byDistance);
    frontier=next;
  }
  return [];
}
const available = computed(() => props.frame.Orders.filter(o => {
  if (!o.CargoKey || !(o.Qty>0) || !((props.frame.Points[o.From]?.Out?.[o.CargoKey] ?? 0)>0)) return false;
  const dest=props.frame.Points[o.To], stock=dest?.In?.[o.CargoKey], cap=dest?.InputCap[o.CargoKey];
  return stock===undefined || cap===undefined || stock<cap;
}));
const byDistance = (a:Order,b:Order) => (a.Distance || Infinity)-(b.Distance || Infinity) || a.ID-b.ID;
const inputPlans = computed(() => missing.value.map(m=>({...m,orders:supplying(props.site,m.key)})));
const outputPlans = computed(() => blocked.value.map(m=>({...m,orders:available.value.filter(o=>o.From===props.site && o.CargoKey===m.key).sort(byDistance)})));
const metric = (o:Order) => [
  o.Distance>0 ? (o.Distance / 100000).toFixed(1)+" km" : "",
  o.Contract?.basePayment !== undefined ? o.Contract.basePayment.toLocaleString()+" cr base" : "",
].filter(Boolean).join(" · ");
</script>
<template>
  <div v-if="inputPlans.length || outputPlans.length" class="blockers">
    <details v-for="p in [...inputPlans,...outputPlans]" :key="('space' in p?'out/':'in/')+p.key">
      <summary v-if="'space' in p">Output {{ p.stock>=p.cap ? 'full' : 'limited' }} · {{ label(p.key) }} {{ p.stock }}/{{ p.cap }} · clear {{ p.space }}</summary>
      <summary v-else>Missing {{ p.qty }} × {{ label(p.key) }}</summary>
      <div v-if="p.orders.length" class="trip">
        <b>{{ 'space' in p ? 'Collect output' : p.orders[0].To===site ? 'Supply this site' : 'Supply upstream production' }}</b>
        <div>#{{ p.orders[0].ID }} · {{ label(p.orders[0].CargoKey!) }}</div>
        <div>{{ frame.Points[p.orders[0].From].Name }} → {{ frame.Points[p.orders[0].To].Name }}</div>
        <small>{{ Math.min(p.orders[0].Qty,frame.Points[p.orders[0].From].Out![p.orders[0].CargoKey!]) }} available at pickup · {{ metric(p.orders[0]) }}</small>
      </div>
      <small v-else>No current order with confirmed pickup stock.</small>
    </details>
  </div>
</template>
<style scoped>
.blockers{margin:5px 0;display:grid;gap:3px}.blockers summary{cursor:pointer;color:#754407;font-weight:650}.trip{border-left:2px solid #43897e;padding:3px 8px;margin:4px 0}.trip small{color:#496477}
</style>
