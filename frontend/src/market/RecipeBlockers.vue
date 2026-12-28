<script setup lang="ts">
import { computed } from "vue";
import { label, type EntityConfig, type Snapshot } from "./economy";

import type {PlanFocus} from "./supplyPlan";
const emit=defineEmits<{plan:[focus:PlanFocus]}>();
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
function plan(key?:string) {
  emit("plan",{site:props.site,slot:props.config.slot,key});
}
</script>
<template>
  <div v-if="missing.length || blocked.length" class="blockers">
    <button v-for="m in missing" :key="m.key" @click="plan(m.key)">Missing {{ m.qty }} × {{ label(m.key) }} · Show chain →</button>
    <button v-for="m in blocked" :key="m.key" @click="plan()">Output {{ m.stock>=m.cap ? 'full' : 'limited' }} · {{ label(m.key) }} {{ m.stock }}/{{ m.cap }} · clear {{ m.space }} →</button>
  </div>
</template>
<style scoped>
.blockers{margin:5px 0;display:grid;gap:3px}.blockers button{cursor:pointer;text-align:left;background:#fff6ee;border:0;border-left:3px solid #ad5346;padding:5px;color:#78402e;font:inherit}
</style>
