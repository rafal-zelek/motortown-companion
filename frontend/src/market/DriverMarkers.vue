<script setup lang="ts">
import { computed } from "vue";
import { Bot, UserRound } from "@lucide/vue";
import { label } from "./economy";
import type { Driver } from "./drivers";
const props = defineProps<{drivers:Driver[]; matrix:DOMMatrix; selected:string; bounds:{left:number;right:number;top:number;bottom:number}}>();
defineEmits<{select:[driver:Driver]}>();
const measure = document.createElement("canvas").getContext("2d")!;
measure.font = "600 11px system-ui";
const markers = computed(() => {
  const b = props.bounds;
  const visible = props.drivers.map(driver => {
    const {x,y} = props.matrix.transformPoint(driver);
    const angle = driver.heading === undefined ? undefined : driver.heading + Math.atan2(props.matrix.b, props.matrix.a)*180/Math.PI;
    return {driver,x,y,angle};
  }).filter(m=>m.x>=b.left-14 && m.x<=b.right+14 && m.y>=b.top-14 && m.y<=b.bottom+14);
  const priority = (d:Driver) => d.id===props.selected ? 2 : Number(d.kind==="player");
  visible.sort((a,b)=>priority(b.driver)-priority(a.driver));
  const occupied = visible.map(m=>({x:m.x-13,y:m.y-13,w:26,h:26}));
  return visible.map(m => {
    const d = m.driver;
    const cargo = d.cargo?.[0];
    const summary = [d.kind==="player" ? d.name : "", d.vehicle,
      cargo ? label(cargo.key) + " × " + cargo.qty + (d.cargo!.length>1 ? " +" + (d.cargo!.length-1) : "") :
        d.vehicle && d.cargo ? "Empty" : ""].filter(Boolean).join(" · ");
    const w = Math.ceil(measure.measureText(summary).width)+10, h=17;
    for (const [x,y] of [[m.x+15,m.y-9],[m.x-w-15,m.y-9],[m.x-w/2,m.y-33],[m.x-w/2,m.y+16]]) {
      if (!summary || x<b.left || y<b.top || x+w>b.right || y+h>b.bottom ||
          occupied.some(r=>x<r.x+r.w && x+w>r.x && y<r.y+r.h && y+h>r.y)) continue;
      occupied.push({x,y,w,h});
      return {...m,tag:{x:x-m.x,y:y-m.y,w},summary};
    }
    return {...m,tag:undefined,summary};
  }).reverse();
});
const description = (d:Driver) => [d.kind === "ai" ? "Company AI" : "Player", d.name, d.vehicle,
  d.cargo?.map(c => label(c.key) + " × " + c.qty).join(", ") || (d.cargo ? "No cargo" : "Cargo unreported")].filter(Boolean).join(" · ");
</script>
<template>
  <svg class="drivers" aria-label="Live driver positions">
    <g v-for="m in markers" :key="m.driver.id" :transform="`translate(${m.x},${m.y})`"
      :class="['marker',m.driver.kind]" :data-driver="m.driver.id" role="button" tabindex="0"
      :aria-label="description(m.driver)" :aria-pressed="m.driver.id===selected"
      @click.stop="$emit('select',m.driver)" @keydown.enter.prevent="$emit('select',m.driver)" @keydown.space.prevent="$emit('select',m.driver)">
      <title>{{ description(m.driver) }}</title>
      <g v-if="m.tag" :transform="`translate(${m.tag.x},${m.tag.y})`" class="driver-tag">
        <rect :width="m.tag.w" height="17" rx="4" fill="white" fill-opacity=".92"/>
        <text x="5" y="12">{{ m.summary }}</text>
      </g>
      <circle r="20" fill="transparent"/>
      <path v-if="m.angle!==undefined" d="M10 -6 L23 0 L10 6 Z" :transform="`rotate(${m.angle})`" class="direction"/>
      <circle r="12" class="pin"/>
      <component :is="m.driver.kind==='ai' ? Bot : UserRound" x="-7.5" y="-7.5" width="15" height="15" stroke="white" :stroke-width="2.4"/>
    </g>
  </svg>
</template>
<style scoped>
.drivers{position:fixed;inset:0;width:100%;height:100dvh;pointer-events:none}
.marker{pointer-events:all;cursor:pointer;--color:#194c98}
.driver-tag text{font:600 11px system-ui;fill:#203445}.marker.ai{--color:#97500d}
.pin,.direction{fill:var(--color);stroke:white;stroke-width:2}
.marker[aria-pressed=true] .pin,.marker:focus .pin{stroke:#ffe47a;stroke-width:3}
</style>
