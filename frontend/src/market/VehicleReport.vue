<script setup lang="ts">
import { computed, ref } from "vue";
import type { VehicleDay } from "./drivers";
const props = defineProps<{days: VehicleDay[]}>();
const selected = ref(0);
const days = computed(() => [...props.days].sort((a,b) => b.ago-a.ago));
const chosen = computed(() => days.value.find(d => d.ago === selected.value) ?? days.value.at(-1));
const balance = (d: VehicleDay) => d.income - d.cost;
const maximum = computed(() => Math.max(1,...days.value.map(d => Math.abs(balance(d)))));
const fmt = new Intl.NumberFormat(undefined, {maximumFractionDigits:0});
const dayLabel = (ago: number) => ago ? ago + (ago === 1 ? " game day ago" : " game days ago") : "Today in game";
</script>
<template>
  <section v-if="chosen" class="vehicle-report" aria-label="Vehicle earnings">
    <strong>Net earnings by game day</strong>
    <div class="days">
      <button v-for="d in days" :key="d.ago" type="button" :aria-pressed="chosen.ago===d.ago"
        :aria-label="dayLabel(d.ago)+', '+fmt.format(balance(d))+' credits net'"
        :title="dayLabel(d.ago)+' · '+fmt.format(balance(d))+' cr'" @click="selected=d.ago">
        <i :class="{loss:balance(d)<0}" :style="{height:Math.max(1,Math.abs(balance(d))/maximum*22)+'px'}"></i>
      </button>
    </div>
    <div>{{ dayLabel(chosen.ago) }} · <b>{{ fmt.format(balance(chosen)) }} cr net</b></div>
    <small>Income {{ fmt.format(chosen.income) }} · Costs {{ fmt.format(chosen.cost) }} cr</small>
    <small>{{ chosen.delivered }} cargo delivered · {{ chosen.passengers }} passengers</small>
  </section>
</template>
<style scoped>
.vehicle-report{margin-top:6px;display:grid;gap:3px}
.days{display:flex;overflow-x:auto;border-bottom:1px solid #c6ccd1}
.days button{position:relative;min-width:16px;flex:1;height:52px;padding:0;border:0;border-radius:0;background:linear-gradient(to bottom,transparent 49%,#87939d 49% 51%,transparent 51%);cursor:pointer}
.days button[aria-pressed=true]{background-color:#e8eef3}
.days i{position:absolute;bottom:50%;left:18%;width:64%;background:#16715b}
.days i.loss{bottom:auto;top:50%;background:#a14332}
</style>
