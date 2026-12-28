<script setup lang="ts">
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
  stockedOnly: boolean; mini: boolean; selected: string; active: string[]; inboundColor: string; outboundColor: string;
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
const measure = document.createElement("canvas").getContext("2d")!;
measure.font = "700 11px system-ui";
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
  const { left, top, right, bottom } = props.bounds;
  const occupied: {x:number; y:number; halfWidth:number}[] = [];
  const active = new Set(props.active);
  const priority = (ids: string[]) => Number(ids.some(id => active.has(id)));
  const sorted = [...groups.entries()].sort((a,b) => priority(b[1].ids) - priority(a[1].ids));
  return sorted.flatMap(([id, e]) => {
    const a = props.matrix.transformPoint(e.from),
      b = props.matrix.transformPoint(e.to);
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const parts = e.cargo.map(flow => ({
      text: label(flow.key) + " × " + flow.qty + (props.showBase
        ? " · " + baseQuote(flow.minBase, flow.maxBase) + (flow.missingBase && flow.minBase !== undefined ? " (partial)" : "")
        : "") + (props.showBase ? " · "+aiLabel(flow.from.id,flow.to.id,flow.key,flow.companyAiLoaded) : ""),
      region: props.regionLabel?.(flow.from.id,flow.to.id),
      dim: props.stockedOnly && (flow.pickupStock ?? 0) <= 0,
    })).sort((a,b) => a.text.localeCompare(b.text));
    const text = parts.map(part => part.text).join(" / ") + (parts[0]?.region ? " · "+parts[0].region : "");
    const position = (t: number) => {
      const bend = 0.24 * t * (1 - t);
      return {x: a.x + t * dx - bend * dy, y: a.y + t * dy + bend * dx};
    };
    const inset = Math.ceil(measure.measureText(text).width / 2) + 4;
    const inside = (p: {x:number; y:number}) => p.x >= left + inset && p.x <= right - inset &&
      p.y >= top + 12 && p.y <= bottom - 12;
    // Keep a direction arrow on the visible section even when its destination is offscreen.
    const steps = Math.max(12, Math.ceil(Math.hypot(dx,dy) / 18));
    let best: number | undefined, cost = Infinity;
    for (let i=0; i<=steps; i++) {
      const t=i/steps;
      const pos=position(t);
      if (!inside(pos)) continue;
      const distance = Math.abs(t-0.62);
      if (distance >= cost || occupied.some(r => Math.abs(r.x-pos.x) < r.halfWidth+inset && Math.abs(r.y-pos.y) < 16)) continue;
      best=t; cost=distance;
    }
    if (best === undefined) return [];
    const angle = Math.atan2(dy + 0.24 * (1 - 2*best)*dx, dx - 0.24 * (1 - 2*best)*dy) * 180/Math.PI;
    const pos = position(best);
    occupied.push({...pos,halfWidth:inset});
    return [{id, ...pos, halfWidth:inset, text, parts, dim:parts.every(p => p.dim), angle, ids:e.ids, color:props.selected ? (e.to.id===props.selected || e.to.hub===props.selected ? props.inboundColor : props.outboundColor) : "#49399b"}];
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
  const occupied: Rect[] = edges.value.map((e) => ({
    x: e.x - e.halfWidth,
    y: e.y - 9,
    w: 2 * e.halfWidth,
    h: 18,
  }));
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
    const height = processes.length ? 54 + 40 * processes.length : 64 + 13 * Math.min(3, readings.length);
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
    <g v-for="e in edges" :key="e.id" :opacity="active.length && !e.ids.some(id=>active.includes(id)) ? 0.25 : 1" :transform="`translate(${e.x},${e.y})`">
      <path d="M-5,-3L3,0L-5,3Z" :fill="e.color" :opacity="e.dim ? 0.25 : 1" :transform="`rotate(${e.angle})`" />
      <text class="cargo" :data-route-group="JSON.stringify(e.ids)" :style="{fill:e.color}" text-anchor="middle" dy="-6"><tspan v-for="(part,i) in e.parts" :key="part.text" :opacity="part.dim ? 0.25 : 1">{{ (i ? " / " : "") + part.text }}</tspan><tspan v-if="e.parts[0]?.region"> · {{ e.parts[0].region }}</tspan></text>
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
      <g v-for="(s,i) in c.processes" :key="s.slot" :transform="`translate(5,${50+40*i})`" class="process-slot">
        <title>Slot {{ s.slot }} · {{ s.recipe }} · {{ s.status ? slotReading(s.status) : "No status" }}</title>
        <svg :width="width-10" height="25">
          <text y="10">S{{ s.slot }} · {{ s.config ? s.ingredient || "∅" : "No recipe" }}</text>
          <text v-if="s.config" y="22">→ {{ s.product || "∅" }}</text>
        </svg>
        <rect y="27" :width="width-48" height="5" rx="2" fill="#cfddde"/>
        <rect v-if="s.percent !== undefined" y="27" :width="(width-48)*s.percent/100" height="5" rx="2" fill="#087d70"/>
        <text :x="width-12" y="33" text-anchor="end">{{ s.percent === undefined ? "—" : s.percent+"%" }}</text>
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
