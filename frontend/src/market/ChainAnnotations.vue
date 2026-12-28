<script setup lang="ts">
import {routeLabel,type LabelBox} from "./routeLabel";
import { aiLabel, baseQuote } from "./economy";
import { computed } from "vue";
import places from "../pois.json";
import { kinds } from "../map/poi";
const placeKinds = new Map(places.map(p => [[p.name,p.x,p.y].join("|"),p.k]));
const coordinateKinds = new Map<string, Set<string>>();
for (const p of places) {
  const key = [p.x,p.y].join(",");
  const values = coordinateKinds.get(key) ?? new Set<string>();
  values.add(p.k);
  coordinateKinds.set(key,values);
}
import { label, recipeItems, processReadings, entitySlots, slotReading, type Flow, type Node } from "./economy";

const props = defineProps<{
  compact:boolean; stockedOnly: boolean; mini: boolean; selected: string; active: string[]; inboundColor: string; outboundColor: string;
  sites: Node[];
  flows: Flow[];
  regionLabel?: (from:string,to:string)=>string;
  showBase?: boolean;
  matrix: DOMMatrix;
  bounds: { left: number; top: number; right: number; bottom: number };
}>();
const emit = defineEmits<{ select: [site: Node] }>();
const width = 186;
function production(site: Node) {
  const entity = site.raw.Entity;
  if (entity) {
    const slots = entitySlots(entity);
    return slots.length ? slots.map(s => "S" + s.slot + " · " + (s.status ? slotReading(s.status) : "No status")) : ["No production process"];
  }
  const values = site.raw.Production?.filter(Number.isFinite) ?? [];
  return values.length ? values.map((value,i) => "S" + (i+1) + " · Progress " + Number(value.toFixed(3))) : ["Production · No telemetry"];
}
function fill(
  level: Record<string, number> | null,
  capacity: Record<string, number>,
) {
  let total = 0,
    used = 0;
  for (const [key, count] of Object.entries(level ?? {})) {
    if (!(capacity[key] > 0) || !Number.isFinite(count)) continue;
    total += capacity[key];
    used += count;
  }
  return total ? Math.round((100 * used) / total) : undefined;
}
const edges = computed(() => {
  const groups = new Map<
    string,
    { from: Node; to: Node; cargo: Flow[]; ids: string[] }
  >();
  for (const flow of props.flows) {
    const id = flow.from.id + "/" + flow.to.id;
    const group = groups.get(id) ?? {
      from: flow.from,
      to: flow.to,
      cargo: [] as Flow[], ids: [] as string[],
    };
    group.ids.push(flow.id);
    group.cargo.push(flow);
    groups.set(id, group);
  }
  const occupied:LabelBox[]=[];
  const active = new Set(props.active);
  const priority = (ids: string[]) => Number(ids.some(id => active.has(id)));
  const sorted = [...groups.entries()].sort((a,b) => priority(b[1].ids) - priority(a[1].ids));
  return sorted.flatMap(([id, e]) => {
    const a = props.matrix.transformPoint(e.from),
      b = props.matrix.transformPoint(e.to);
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const selected=props.compact ? e.cargo.find(flow=>flow.id===props.active[0]) : undefined;
    const showCaption=!props.compact || !!selected;
    const parts = (selected ? [selected] : e.cargo).map(flow => ({
      text: label(flow.key) + " × " + flow.qty + (props.showBase
        ? " · " + baseQuote(flow.minBase, flow.maxBase) + (flow.missingBase && flow.minBase !== undefined ? " (partial)" : "")
        : "") + (props.showBase ? " · "+aiLabel(flow.from.id,flow.to.id,flow.key,flow.companyAiLoaded) : ""),
      region: props.regionLabel?.(flow.from.id,flow.to.id),
      dim: props.stockedOnly && (flow.pickupStock ?? 0) <= 0,
    })).sort((a,b) => a.text.localeCompare(b.text));
    if (parts[0]?.region) parts[parts.length-1].text+=" · "+parts[0].region;
    const layout=routeLabel(a,{x:(a.x+b.x)/2-.12*dy,y:(a.y+b.y)/2+.12*dx},b,props.bounds,showCaption ? parts : [{text:"·"}],showCaption ? occupied : []);
    return layout ? [{id,...layout,showCaption,dim:parts.every(p=>p.dim),ids:e.ids,color:props.selected ?
      (e.to.id===props.selected || e.to.hub===props.selected ? props.inboundColor : props.outboundColor) : "#49399b"}] : [];
  });
});
const markers = computed(() => {
  const groups = new Map<string,{site:Node; x:number; y:number}[]>();
  const {left,top,right,bottom}=props.bounds;
  for (const site of props.sites) {
    const {x,y}=props.matrix.transformPoint(site);
    if (x<left || x>right || y<top || y>bottom) continue;
    const k=[Math.round(site.x),Math.round(site.y)].join(",");
    const sites=groups.get(k) ?? [];
    sites.push({site,x,y});
    groups.set(k,sites);
  }
  return [...groups.values()].flatMap(group => group.map(({site,x,y},i) => {
    const radius=group.length>1 ? Math.max(19,group.length*6) : 0;
    const angle=i*2*Math.PI/group.length;
    const sx=Math.round(site.x), sy=Math.round(site.y);
    const candidates=coordinateKinds.get([sx,sy].join(","));
    const kind=placeKinds.get([site.name,sx,sy].join("|")) ??
      (site.name==="Resident" && candidates?.has("resident") ? "resident" :
        candidates?.size===1 ? [...candidates][0] : "cargo");
    return {site,x,y,px:x+radius*Math.cos(angle),py:y+radius*Math.sin(angle), kind:kinds[kind] ?? kinds.cargo};
  })).sort((a,b)=>Number(a.site.id===props.selected)-Number(b.site.id===props.selected));
});
const cards = computed(() => {
  const bounds = props.bounds;
  type Rect = {x:number; y:number; w:number; h:number};
  const occupied: Rect[] = edges.value.filter(e=>e.showCaption).map(e=>e.box);
  for (const m of markers.value) occupied.push({x:m.px-19,y:m.py-19,w:38,h:38});
  const cellSize = 220;
  const occupiedGrid = new Map<string, Rect[]>();
  const gridKey = (x:number,y:number) => Math.floor(x/cellSize)+"/"+Math.floor(y/cellSize);
  const addOccupied = (rect:Rect) => {
    const minX=Math.floor(rect.x/cellSize), maxX=Math.floor((rect.x+rect.w)/cellSize);
    const minY=Math.floor(rect.y/cellSize), maxY=Math.floor((rect.y+rect.h)/cellSize);
    for(let gx=minX;gx<=maxX;gx++) for(let gy=minY;gy<=maxY;gy++) {
      const key=gx+"/"+gy, bucket=occupiedGrid.get(key) ?? [];
      bucket.push(rect); occupiedGrid.set(key,bucket);
    }
  };
  const overlaps = (rect:Rect) => {
    const seen = new Set<Rect>();
    const minX=Math.floor(rect.x/cellSize), maxX=Math.floor((rect.x+rect.w)/cellSize);
    const minY=Math.floor(rect.y/cellSize), maxY=Math.floor((rect.y+rect.h)/cellSize);
    for(let gx=minX;gx<=maxX;gx++) for(let gy=minY;gy<=maxY;gy++) {
      for(const r of occupiedGrid.get(gx+"/"+gy) ?? []) seen.add(r);
    }
    return [...seen].some(r => rect.x < r.x+r.w+5 && rect.x+rect.w+5 > r.x &&
      rect.y < r.y+r.h+4 && rect.y+rect.h+4 > r.y);
  };
  for (const rect of occupied) addOccupied(rect);
  return props.sites.flatMap((site) => {
    const pin = props.matrix.transformPoint(site);
    if (
      pin.x < bounds.left ||
      pin.x > bounds.right ||
      pin.y < bounds.top ||
      pin.y > bounds.bottom
    )
      return [];
    const readings = production(site);
    const processes = processReadings(site.raw.Entity);
    const height = processes.length ? 54 + 52 * processes.length : 64 + 13 * Math.min(3, readings.length);
    let best = { x: pin.x, y: pin.y },
      leastOverlap = Infinity,
      shortest = Infinity;
    const consider = (left: number, top: number) => {
      const x = Math.max(
        bounds.left + 2,
        Math.min(bounds.right - width - 2, left),
      );
      const y = Math.max(
        bounds.top + 2,
        Math.min(bounds.bottom - height - 2, top),
      );
      const overlap = overlaps({x:x-2,y:y-2,w:width+4,h:height+4}) ? 1 : 0;
      const distance = Math.hypot(
        pin.x - (x + width / 2),
        pin.y - (y + height / 2),
      );
      if (
        overlap < leastOverlap ||
        (overlap === leastOverlap && distance < shortest)
      ) {
        leastOverlap = overlap;
        shortest = distance;
        best = { x, y };
      }
    };
    for (const radius of [10, 30, 55, 85, 125]) {
      for (const [dx, dy] of [
        [1, -1],
        [-1, -1],
        [1, 1],
        [-1, 1],
        [0, -1],
        [0, 1],
        [1, 0],
        [-1, 0],
      ]) {
        consider(
          pin.x + dx * radius - ((1 - dx) * width) / 2,
          pin.y + dy * radius - ((1 - dy) * height) / 2,
        );
      }
    }
    // Crowded factory compounds can have several delivery sites at the same entrance.
    if (leastOverlap > 0) {
      for (let x = bounds.left + 2; x < bounds.right; x += width / 3)
        for (let y = bounds.top + 2; y < bounds.bottom; y += height / 3)
          consider(x, y);
    }
    const { x, y } = best;
    addOccupied({ x, y, w: width, h: height });
    return [
      {
        site,
        x,
        y,
        pin,
        readings, height, processes,
        outputs: [
          ...new Set(
            site.raw.Entity ? site.raw.Entity.configs.flatMap(config => recipeItems(config.outputs, config.outputTypes).map(item => item.name)) :
              site.ref?.recipes.flatMap((recipe) => Object.keys(recipe.b).map(label)) ?? [],
          ),
        ],
        rows: [
          { name: "In", value: fill(site.raw.In, site.raw.InputCap) },
          { name: "Out", value: fill(site.raw.Out, site.raw.OutputCap) },
        ],
      },
    ];
  });
});
</script>
<template>
  <svg
    class="process"
    aria-label="Selected chain cargo and current inventory fill"
  >
    <template v-if="!mini">
    <g v-for="c in cards" :key="c.site.id">
      <line
        :x1="c.pin.x"
        :y1="c.pin.y"
        :x2="c.x + width / 2"
        :y2="c.y + c.height / 2"
        stroke="#64748b"
        stroke-width="1"
      />
    </g>
    </template>
    <g v-for="e in edges" :key="e.id" :opacity="active.length && !e.ids.some(id=>active.includes(id)) ? 0.25 : 1">
      <path d="M-5,-3L3,0L-5,3Z" :fill="e.color" :opacity="e.dim ? 0.25 : 1" :transform="`translate(${e.anchor.x} ${e.anchor.y}) rotate(${e.angle})`" />
      <text v-if="e.showCaption" class="cargo" :data-route-group="JSON.stringify(e.ids)" :style="{fill:e.color}" text-anchor="middle">
        <tspan v-for="(line,i) in e.lines" :key="i" :x="e.box.x+e.box.w/2" :y="e.box.y+12+i*14" :opacity="line.dim ? .25 : 1">{{line.text}}</tspan>
      </text>
    </g>
    <template v-if="!mini">
    <g
      v-for="c in cards"
      :key="'card' + c.site.id"
      :transform="`translate(${c.x},${c.y})`"
      :aria-label="c.site.name" :data-site-id="c.site.id"
      class="site-stock" role="button" tabindex="0"
      @click="emit('select', c.site)" @keydown.enter.prevent="emit('select', c.site)"
      @keydown.space.prevent="emit('select', c.site)"
    >
      <rect
        :width="width"
        :height="c.height"
        rx="6"
        fill="white"
        stroke="#9eafbf"
      />
      <title>
        {{ c.site.name }} · {{ c.readings.join("; ") }} · Current inventory fill
        <template v-if="c.outputs.length"> · Recipe outputs:
        {{ c.outputs.join(", ") }}</template>
      </title>
      <svg x="5" y="2" :width="width - 10" height="14">
        <text y="11" class="name">{{ c.site.name }}</text>
      </svg>
      <g
        v-for="(row, i) in c.rows"
        :key="row.name"
        :transform="`translate(6,${19 + 15 * i})`"
      >
        <text y="8">{{ row.name }}</text>
        <rect x="24" y="1" width="54" height="6" rx="3" fill="#e1e6ec" />
        <rect
          v-if="row.value !== undefined"
          x="24"
          y="1"
          :width="(54 * Math.min(100, Math.max(0, row.value))) / 100"
          height="6"
          rx="3"
          :fill="i ? '#6d49ba' : '#057c76'"
        />
        <text :x="width - 12" y="8" text-anchor="end">
          {{ row.value === undefined ? "No data" : row.value + "%" }}
        </text>
      </g>
      <g v-for="(s,i) in c.processes" :key="s.slot" :transform="`translate(5,${50+52*i})`" class="process-slot">
        <title>Slot {{ s.slot }} · {{ s.recipe }} · {{ s.status ? slotReading(s.status) : "No status" }}</title>
        <svg :width="width-10" height="25">
          <text y="10">S{{ s.slot }} · {{ s.config ? s.ingredient || "∅" : "No recipe" }}</text>
          <text v-if="s.config" y="22">→ {{ s.product || "∅" }}</text>
        </svg>
        <text v-if="s.baseCycles" y="34">Base · {{ Number(s.baseCycles.toFixed(1)) }} cycles/h</text>
        <rect y="39" :width="width-48" height="5" rx="2" fill="#cfddde"/>
        <rect v-if="s.percent !== undefined" y="39" :width="(width-48)*s.percent/100" height="5" rx="2" fill="#087d70"/>
        <text :x="width-12" y="45" text-anchor="end">{{ s.percent === undefined ? "—" : s.percent+"%" }}</text>
      </g>
      <template v-if="!c.processes.length">
      <svg v-for="(reading,i) in c.readings.slice(0,3)" :key="i" x="5" :y="49+13*i" :width="width - 10" height="14">
        <text y="11">{{ reading }}{{ i === 2 && c.readings.length > 3 ? " +" + (c.readings.length-3) : "" }}</text>
      </svg>
      <svg x="5" :y="c.height-15" :width="width - 10" height="13">
        <text y="10">
          {{ c.site.raw.Entity ? "Recipe" : "Reference" }} ·
          {{
            c.outputs.length
              ? c.outputs[0] +
                (c.outputs.length > 1 ? " +" + (c.outputs.length - 1) : "")
              : "No record"
          }}
        </text>
      </svg>
      </template>
    </g>
    </template>
    <g :class="mini ? 'mini-layer' : 'detail-markers'">
      <g v-for="m in markers" :key="m.site.id" :data-site-id="m.site.id" :aria-label="m.site.name"
        class="poi-marker" :class="{'mini-site':mini}" :transform="`translate(${m.px},${m.py})`">
        <line v-if="m.x!==m.px || m.y!==m.py" :x1="m.x-m.px" :y1="m.y-m.py" x2="0" y2="0" stroke="#506572"/>
        <circle :r="m.site.id===selected ? 18 : 15" :fill="m.kind[1]" :stroke="m.site.id===selected ? '#54278b' : 'white'" stroke-width="3"/>
        <component :is="m.kind[2]" x="-10" y="-10" width="20" height="20" color="#102435" :stroke-width="2.4"/>
        <circle class="marker-target" r="20" fill="transparent"/>
      </g>
    </g>
  </svg>
</template>
<style scoped>
.process {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100dvh;
  pointer-events: none;
  overflow: hidden;
}
.site-stock { pointer-events: none; }
text {
  font: 10px system-ui;
  fill: #1c344b;
}
.name {
  font-weight: 700;
}
.cargo {
  font-weight: 700;
  font-size: 11px;
  fill: #352170;
  stroke: white;
  stroke-width: 4px;
  stroke-linejoin: round;
  paint-order: stroke;
}
</style>
