<script setup lang="ts">
import {computed} from "vue";
import {aiLabel,baseQuote,label,type Snapshot} from "./economy";
import type {PlanLeg} from "./supplyPlan";
const props=defineProps<{regionLabel?:(from:string,to:string)=>string;legs:PlanLeg[];frame:Snapshot;matrix:DOMMatrix;expanded:boolean;bounds:{left:number;right:number;top:number;bottom:number}}>();
defineEmits<{inspect:[leg:PlanLeg]}>();
const lines=computed(()=>props.legs.map((leg,i)=>{
  const at=(id:string)=>{const p=props.frame.Points[id];return props.matrix.transformPoint({x:p.X,y:p.Y});};
  const a=at(leg.from),b=at(leg.to),dx=b.x-a.x,dy=b.y-a.y;
  const bend=0.1+(i%3)*0.035;
  const cx=(a.x+b.x)/2-dy*bend,cy=(a.y+b.y)/2+dx*bend;
  // Anchor the label on a visible part of the curve when a remote endpoint is off-screen.
  const atT=(t:number)=>({x:(1-t)**2*a.x+2*t*(1-t)*cx+t*t*b.x,y:(1-t)**2*a.y+2*t*(1-t)*cy+t*t*b.y});
  const bounds=props.bounds;
  let pos=atT(.5);
  for (let j=0;j<=50;j++) {
    const t=.5+(j%2 ? -1 : 1)*Math.ceil(j/2)/50;
    const candidate=atT(t);
    if (candidate.x>bounds.left+55 && candidate.x<bounds.right-55 && candidate.y>bounds.top+20 && candidate.y<bounds.bottom-16) {pos=candidate;break;}
  }
  const {x,y}=pos;
  return {leg,i,x,y,angle:Math.atan2(dy,dx)*180/Math.PI,d:`M${a.x},${a.y} Q${cx},${cy} ${b.x},${b.y}`};
}));
</script>
<template>
  <svg class="plan-lines" aria-label="Supply dependencies">
    <g v-for="l in lines" :key="[l.leg.from,l.leg.to,l.leg.key,l.i].join('/')" :class="l.leg.order?'ready':'waiting'"
      :data-plan-step="l.i" role="button" tabindex="0" :aria-label="[label(l.leg.key),frame.Points[l.leg.from].Name,frame.Points[l.leg.to].Name,l.leg.reason].join(' · ')"
      @click.stop="$emit('inspect',l.leg)" @keydown.enter.prevent="$emit('inspect',l.leg)">
      <title>{{ frame.Points[l.leg.from].Name }} → {{ frame.Points[l.leg.to].Name }} · {{ label(l.leg.key) }} · {{ l.leg.reason }}</title>
      <path :d="l.d" class="hit"/><path :d="l.d" class="stroke"/>
      <g :transform="`translate(${l.x},${l.y})`"><path d="M-5,-4L5,0L-5,4Z" :transform="`rotate(${l.angle})`" fill="currentColor"/>
        <text y="-7" text-anchor="middle">{{ expanded ? (l.i+1)+'. ' : '' }}{{ label(l.leg.key) }}<tspan v-if="l.leg.order"> · {{ baseQuote(l.leg.order.Contract?.basePayment) }}</tspan> · {{ aiLabel(l.leg.from,l.leg.to,l.leg.order?.CargoKey || l.leg.key,l.leg.order?.companyAiLoaded) }}<tspan v-if="regionLabel?.(l.leg.from,l.leg.to)"> · {{ regionLabel(l.leg.from,l.leg.to) }}</tspan></text></g>
    </g>
  </svg>
</template>
<style scoped>
.plan-lines{position:fixed;inset:0;width:100%;height:100dvh;pointer-events:none}.plan-lines g[role]{cursor:pointer}.waiting{color:#ae3d3c}.ready{color:#08765d}.hit{stroke:transparent;stroke-width:14;fill:none;pointer-events:stroke}.stroke{fill:none;stroke:currentColor;stroke-width:2.5}.waiting .stroke{stroke-dasharray:6 5}.plan-lines text{pointer-events:all;font:650 11px system-ui;fill:currentColor;paint-order:stroke;stroke:white;stroke-width:3px;stroke-linejoin:round}
</style>
