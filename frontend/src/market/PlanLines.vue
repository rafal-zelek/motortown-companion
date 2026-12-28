<script setup lang="ts">
import {routeLabel,type LabelBox} from "./routeLabel";
import {computed} from "vue";
import {aiLabel,baseQuote,label,type Snapshot} from "./economy";
import type {PlanLeg} from "./supplyPlan";
const props=defineProps<{regionLabel?:(from:string,to:string)=>string;compact:boolean;selectedStep:number;flowSelected:boolean;legs:PlanLeg[];frame:Snapshot;matrix:DOMMatrix;expanded:boolean;bounds:{left:number;right:number;top:number;bottom:number}}>();
defineEmits<{inspect:[leg:PlanLeg]}>();
const lines=computed(()=>{
 const occupied:LabelBox[]=[];
 return props.legs.map((leg,i)=>{
  const at=(id:string)=>{const p=props.frame.Points[id];return props.matrix.transformPoint({x:p.X,y:p.Y});};
  const a=at(leg.from),b=at(leg.to),dx=b.x-a.x,dy=b.y-a.y;
  const bend=0.1+(i%3)*0.035;
  const cx=(a.x+b.x)/2-dy*bend,cy=(a.y+b.y)/2+dx*bend;
  const region=props.regionLabel?.(leg.from,leg.to);
  const caption=(props.expanded ? (i+1)+'. ' : '')+
    [label(leg.key),leg.order && baseQuote(leg.order.Contract?.basePayment),
     aiLabel(leg.from,leg.to,leg.order?.CargoKey || leg.key,leg.order?.companyAiLoaded),region].filter(Boolean).join(" · ");
  const showCaption=!props.compact || i===props.selectedStep;
  const layout=routeLabel(a,{x:cx,y:cy},b,props.bounds,[{text:showCaption ? caption : "·"}],showCaption ? occupied : []);
  return {leg,i,layout,showCaption,d:`M${a.x},${a.y} Q${cx},${cy} ${b.x},${b.y}`};
 });
});
</script>
<template>
  <svg class="plan-lines" aria-label="Supply dependencies">
    <g v-for="l in lines" :key="[l.leg.from,l.leg.to,l.leg.key,l.i].join('/')" :class="l.leg.order?'ready':'waiting'"
      :opacity="compact && (flowSelected || selectedStep>=0 && selectedStep!==l.i) ? .26 : 1" :data-plan-step="l.i" role="button" tabindex="0" :aria-label="[label(l.leg.key),frame.Points[l.leg.from].Name,frame.Points[l.leg.to].Name,l.leg.reason].join(' · ')"
      @click.stop="$emit('inspect',l.leg)" @keydown.enter.prevent="$emit('inspect',l.leg)">
      <title>{{ frame.Points[l.leg.from].Name }} → {{ frame.Points[l.leg.to].Name }} · {{ label(l.leg.key) }} · {{ l.leg.reason }}</title>
      <path :d="l.d" class="hit"/><path :d="l.d" class="stroke"/>
      <template v-if="l.layout">
        <path d="M-5,-4L5,0L-5,4Z" :transform="`translate(${l.layout.anchor.x} ${l.layout.anchor.y}) rotate(${l.layout.angle})`" fill="currentColor"/>
        <text v-if="l.showCaption" text-anchor="middle"><tspan v-for="(line,j) in l.layout.lines" :key="j" :x="l.layout.box.x+l.layout.box.w/2" :y="l.layout.box.y+12+j*14">{{line.text}}</tspan></text>
      </template>
    </g>
  </svg>
</template>
<style scoped>
.plan-lines{position:fixed;inset:0;width:100%;height:100dvh;pointer-events:none}.plan-lines g[role]{cursor:pointer}.waiting{color:#ae3d3c}.ready{color:#08765d}.hit{stroke:transparent;stroke-width:14;fill:none;pointer-events:stroke}.stroke{fill:none;stroke:currentColor;stroke-width:2.5}.waiting .stroke{stroke-dasharray:6 5}.plan-lines text{pointer-events:all;font:650 11px system-ui;fill:currentColor;paint-order:stroke;stroke:white;stroke-width:3px;stroke-linejoin:round}
</style>
