<script setup lang="ts">
import { computed, ref, onMounted, watch, shallowRef } from "vue";
import {
  ArrowLeft,
  ArrowRight,
  ChartNoAxesCombined,
  RotateCcw,
  Focus,
  Plus,
  Minus,
  PackageOpen,
  Factory,
  MapPin,
} from "@lucide/vue";
import { renderer } from "../map/render";
import { Camera, gestures } from "../map/camera";
import { pois } from "../map-content";
import { inventory, goods, match, type Stock, type Recipe } from "./model";
import "../map.css";

const item = ref("Cheese Box"),
  selection = ref(""),
  changes = ref<Record<string, number>>({}),
  note = ref("");
const rows = computed(() => inventory(item.value, changes.value));
const selected = computed(() =>
  rows.value.find((r) => r.id === selection.value),
);
const pair = computed(() => match(rows.value, selected.value));
const focus = computed(() => selected.value ?? pair.value?.b ?? rows.value[0]);
const recipes = computed(
  () =>
    focus.value?.site.recipes.filter(
      (r) => item.value in r.inputs || item.value in r.outputs,
    ) ?? [],
);
function bottleneck(r: Recipe) {
  const site = focus.value?.site;
  if (!site || !Object.keys(r.inputs).length) return "";
  const counts = Object.entries(r.inputs).map(([name, n]) => {
    const row = inventory(name, changes.value).find(
      (x) => x.site === site && !x.source,
    );
    return { name, count: row ? Math.floor(row.units / n) : undefined };
  });
  if (counts.some((x) => x.count === undefined)) return "Input stock unknown";
  const min = Math.min(...counts.map((x) => x.count!));
  const limit = counts
    .filter((x) => x.count === min)
    .map((x) => x.name)
    .join(" + ");
  return min === 0
    ? "Missing " + limit
    : min + " batches from stock · limited by " + limit;
}
const sides = computed(() =>
  [true, false].map((source) => {
    const list = rows.value.filter((r) => r.source === source);
    return { source, list, total: list.reduce((sum, r) => sum + r.gap, 0) };
  }),
);
function choose(r: Stock) {
  selection.value = selection.value === r.id ? "" : r.id;
  note.value = "";
}
function ship() {
  const p = pair.value;
  if (!p) return;
  changes.value[p.a.id] = p.a.units - p.qty;
  changes.value[p.b.id] = p.b.units + p.qty;
  note.value = "Moved " + p.qty + " to " + p.b.site.name;
  selection.value = "";
}
function reset() {
  changes.value = {};
  selection.value = "";
  note.value = "";
}
function pickup(r: Stock) {
  location.assign("/?pickup=" + r.site.x + "," + r.site.y);
}
const canvas = ref<HTMLCanvasElement>(),
  cam = new Camera();
let view: ReturnType<typeof renderer>, input: ReturnType<typeof gestures>;
const pins = shallowRef<
  { r: Stock; x: number; y: number; u: number; v: number }[]
>([]);
const line = computed(
  () =>
    pair.value &&
    [pair.value.a, pair.value.b].map((r) =>
      pins.value.find((p) => p.r.id === r.id),
    ),
);
const towns = pois.filter((p) => p.k === "area");
const small = () => innerWidth <= 720;
function fit() {
  input.stop();
  const xs = rows.value.map((r) => r.site.x),
    ys = rows.value.map((r) => r.site.y);
  const l = small() ? 0 : 396,
    h = small() ? innerHeight * 0.47 : innerHeight,
    w = innerWidth - l;
  const mid = (arr: number[]) => (Math.min(...arr) + Math.max(...arr)) / 2;
  const span = (arr: number[]) =>
    Math.max(60000, Math.max(...arr) - Math.min(...arr));
  cam.zoom = Math.min(
    6.6,
    Math.log2(
      (2200000 / 256) *
        Math.min(
          Math.max(100, w - 180) / span(xs),
          Math.max(80, h - 176) / span(ys),
        ),
    ),
  );
  cam.lock([mid(xs), mid(ys)], l + w / 2, h / 2 + 12);
  draw();
}
let queued = false;
function draw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    view.paint(undefined, undefined, new Set(["area"]), towns, false);
    const m = cam.matrix(),
      out: typeof pins.value = [];
    for (const r of rows.value) {
      const { x, y } = m.transformPoint(r.site);
      let u = x,
        v = y;
      for (
        let i = 1;
        i < 40 &&
        out.some((p) => Math.abs(p.u - u) < 65 && Math.abs(p.v - v) < 38);
        i++
      ) {
        u = x + Math.round(Math.sin(i * 2.4) * Math.sqrt(i) * 33);
        v = y + Math.round(Math.cos(i * 2.4) * Math.sqrt(i) * 25);
      }
      out.push({ r, x, y, u, v });
    }
    pins.value = out;
  });
}
watch(item, () => {
  selection.value = "";
  note.value = "";
  fit();
});
watch(rows, draw);
onMounted(() => {
  view = renderer(canvas.value!, cam, draw);
  input = gestures(
    canvas.value!,
    cam,
    draw,
    () => {},
    () => false,
    () => () => {
      selection.value = "";
    },
    () => {},
  );
  fit();
  window.addEventListener("resize", fit);
  view.load().catch(() => (note.value = "Roads unavailable"));
});
</script>
<template>
  <canvas id="map" ref="canvas" aria-label="Jeju cargo map" />
  <div class="market">
    <svg class="flows" v-if="pins.length">
      <g v-if="line && line[0] && line[1]">
        <line
          v-for="color in ['white', '#6b40da']"
          :key="color"
          :x1="line[0].x"
          :y1="line[0].y"
          :x2="line[1].x"
          :y2="line[1].y"
          :stroke="color"
          :stroke-width="color === 'white' ? 7 : 4"
          :stroke-dasharray="color === 'white' ? '' : '10 5'"
        />
      </g>
      <g v-for="p in pins" :key="p.r.id">
        <line
          :x1="p.x"
          :y1="p.y"
          :x2="p.u"
          :y2="p.v"
          stroke="#253447"
          stroke-width="1.5"
        />
        <circle :cx="p.x" :cy="p.y" r="4" fill="#253447" />
      </g>
    </svg>
    <button
      v-for="p in pins"
      :key="p.r.id"
      class="pin"
      :class="{
        supply: p.r.source,
        picked: focus?.id === p.r.id,
        zero: !p.r.gap,
      }"
      :style="{ left: p.u + 'px', top: p.v + 'px' }"
      :title="p.r.site.name"
      @click="choose(p.r)"
    >
      {{ p.r.gap ? (p.r.source ? "+" : "−") + p.r.gap : "✓" }}
    </button>
    <div class="tools">
      <button aria-label="Fit locations" @click="fit"><Focus /></button
      ><button aria-label="Zoom in" @click="input.scale(1)"><Plus /></button
      ><button aria-label="Zoom out" @click="input.scale(-1)"><Minus /></button>
    </div>
    <div class="board">
      <div class="head">
        <a href="/" aria-label="Back to map"><ArrowLeft :size="21" /></a
        ><strong>Cargo market</strong><span>Simulated stock</span
        ><button aria-label="Reset stocks" @click="reset">
          <RotateCcw :size="17" />
        </button>
      </div>
      <div class="picker">
        <PackageOpen :size="20" /><select v-model="item" aria-label="Commodity">
          <option v-for="g in goods" :key="g">{{ g }}</option>
        </select>
      </div>
      <div class="scroll">
        <div class="balance">
          <div
            v-for="s in sides"
            :key="String(s.source)"
            :class="{ supply: s.source }"
          >
            <b>{{ s.source ? "+" : "−" }}{{ s.total }}</b>
            {{ s.source ? "Surplus" : "Shortage" }}
          </div>
        </div>
        <div class="plan" v-if="pair">
          <div class="eyebrow">
            <ChartNoAxesCombined :size="15" /> Suggested transfer
            <span>{{ pair.distance.toFixed(1) }} km direct</span>
          </div>
          <div class="itinerary">
            <button @click="choose(pair.a)">
              {{ pair.a.site.name }}</button><ArrowRight :size="17" /><button
              @click="choose(pair.b)"
            >
              {{ pair.b.site.name }}
            </button>
          </div>
          <div class="actions">
            <button @click="pickup(pair.a)"><MapPin :size="15" />Pickup</button
            ><button @click="ship">Simulate {{ pair.qty }} units</button>
          </div>
        </div>
        <p class="empty" v-else>
          No matching transfer in this sample.
          <button v-if="selected" @click="selection = ''">Show all</button>
        </p>
        <div v-if="note" role="status">{{ note }}</div>
        <div v-if="focus" class="recipe">
          <div class="eyebrow"><Factory :size="15" />{{ focus.site.name }}</div>
          <div v-for="(r, i) in recipes" :key="i" class="chain">
            <button
              v-for="(qty, g) in r.inputs"
              :key="g"
              :disabled="!goods.includes(String(g))"
              @click="item = String(g)"
            >
              {{ qty }} × {{ g }}
            </button>
            <ArrowRight v-if="Object.keys(r.inputs).length" :size="14" />
            <button
              v-for="(qty, g) in r.outputs"
              :key="g"
              :disabled="!goods.includes(String(g))"
              @click="item = String(g)"
            >
              {{ qty }} × {{ g }}
            </button>
            <small v-if="r.seconds">{{ r.seconds }}s</small>
            <small v-if="Object.keys(r.inputs).length" class="limit">{{
              bottleneck(r)
            }}</small>
          </div>
          <small v-if="!recipes.length">No recipe listed for this cargo.</small>
        </div>
        <div
          v-for="s in sides"
          :key="String(s.source)"
          :class="{ supply: s.source }"
        >
          <h3>
            {{ s.source ? "Pickup" : "Drop-off" }} · {{ s.list.length }}
            <span>Stock / capacity</span>
          </h3>
          <button
            v-for="r in s.list"
            :key="r.id"
            class="row"
            :aria-pressed="focus?.id === r.id"
            @click="choose(r)"
          >
            <b>{{ r.gap ? (s.source ? "+" : "−") + r.gap : "✓" }}</b><span>{{
              r.site.name
            }}</span
            ><small
              >{{ r.units }} / {{ r.cap
              }}<i><em :style="{ width: (r.units / r.cap) * 100 + '%' }" /></i
            ></small>
          </button>
        </div>
        <p class="fine">
          Demo · Named AMC 721a sites, recipes and capacities. Simulated stock
          against a 50% target. Transfers prioritize quantity, then
          straight-line distance. No live orders or game changes.
        </p>
      </div>
    </div>
  </div>
</template>
<style scoped>
.market {
  --tone: #b62946;
  --soft: #ffe6eb;
  color: #172734;
}
.supply {
  --tone: #006d59;
  --soft: #cef8e8;
}
.flows {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.pin {
  position: fixed;
  transform: translate(-50%, -50%);
  border: 2px solid white;
  color: white;
  background: var(--tone);
  font-size: 15px;
  min-width: 48px;
  padding: 5px 10px;
  box-shadow: 0 2px 6px #16395445;
}
.pin.picked {
  outline: 3px solid #6b40da;
  z-index: 1;
}
.zero {
  background: #657889;
}
.board,
.tools button {
  background: white;
  box-shadow: 0 5px 26px #142b4833;
}
.board {
  position: fixed;
  z-index: 3;
  inset: 14px auto 14px 14px;
  border-radius: 22px;
  display: flex;
  flex-direction: column;
  width: 370px;
  overflow: hidden;
}
.scroll {
  overflow: auto;
  padding: 0 16px 16px;
  overscroll-behavior: contain;
}
.tools {
  position: fixed;
  right: 14px;
  top: 14px;
  display: grid;
  gap: 8px;
  z-index: 2;
}
.tools button,
.head a,
.head button {
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  padding: 0;
  color: inherit;
}
.head,
.picker,
.balance,
.plan > div,
.recipe > div,
.row,
.actions button {
  display: flex;
  align-items: center;
  gap: 7px;
}
.head {
  padding: 10px 6px 6px;
  gap: 2px;
}
.head strong {
  font-size: 19px;
  letter-spacing: -0.6px;
}
.head span {
  margin-left: auto;
  background: #fff0c7;
  color: #814504;
  border-radius: 12px;
  padding: 4px 8px;
  font-size: 11px;
  font-weight: 700;
}
.picker {
  margin: 0 16px 12px;
  background: #eff4f7;
  border-radius: 13px;
  padding: 0 12px;
  min-height: 44px;
}
select {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: 0;
  font-weight: 700;
  height: 42px;
}
.balance > div {
  flex: 1;
  background: var(--soft);
  color: var(--tone);
  font-weight: 600;
  padding: 10px;
  border-radius: 12px;
  font-size: 13px;
}
.balance b {
  font-size: 19px;
  margin-right: 3px;
}
.plan,
.empty {
  background: #182941;
  color: white;
  border-radius: 16px;
  margin: 12px 0;
  padding: 14px;
}
.eyebrow,
h3 {
  font-weight: 700;
  font-size: 13px;
  letter-spacing: 0.1px;
}
.plan .eyebrow {
  color: #8eecfa;
}
.eyebrow span,
h3 span {
  margin-left: auto;
  font-size: 11px;
  font-weight: 500;
}
.eyebrow span {
  color: #d6e4ff;
}
.itinerary {
  margin: 13px 0;
  justify-content: space-between;
}
.itinerary button,
.empty button {
  padding: 0;
  background: none;
  text-align: left;
  font-size: 16px;
  max-width: 44%;
}
.itinerary button:last-child {
  text-align: right;
}
.itinerary button:hover,
.empty button {
  text-decoration: underline;
}
.actions button {
  justify-content: center;
  flex: 1;
  background: #314762;
  font-size: 13px;
  white-space: nowrap;
  padding: 10px;
}
.actions button:last-child {
  background: #35daf8;
  color: #072739;
  flex: 1.55;
}
.actions button:hover {
  filter: brightness(1.13);
}
.recipe {
  border-bottom: 1px solid #e3eaf1;
  padding: 3px 0 12px;
}
.chain {
  flex-wrap: wrap;
  margin-top: 8px;
}
.limit {
  width: 100%;
  font-weight: 600;
}
.chain button,
.empty button {
  font-size: 12px;
}
.chain button {
  background: #eee9ff;
  color: #5835b6;
  padding: 6px 9px;
  border-radius: 8px;
}
.chain button:hover {
  background: #dfd3ff;
}
h3 {
  display: flex;
  margin: 14px 4px 5px;
}
.row {
  width: 100%;
  padding: 8px 5px;
  border-radius: 10px;
  text-align: left;
  font-size: 13px;
}
.row[aria-pressed="true"] {
  background: #f2efff;
  box-shadow: inset 0 0 0 1px #cec3fc;
}
.row b {
  color: var(--tone);
  background: var(--soft);
  border-radius: 8px;
  min-width: 44px;
  text-align: center;
  padding: 6px;
}
.row small {
  margin-left: auto;
  text-align: right;
  min-width: 64px;
  font-variant-numeric: tabular-nums;
}
i,
em {
  display: block;
  height: 4px;
  border-radius: 3px;
  background: #e1e8ed;
}
i {
  margin-top: 4px;
}
em {
  background: var(--tone);
}
.fine,
small,
h3 span {
  color: #556879;
}
.fine,
[role="status"] {
  font-size: 12px;
  line-height: 1.45;
}
[role="status"] {
  color: #006d59;
  margin-bottom: 10px;
}
@media (max-width: 720px) {
  .board {
    inset: auto 0 0;
    width: 100%;
    height: 53dvh;
    border-radius: 21px 21px 0 0;
  }
  .head {
    padding: 2px 6px;
  }
  .picker {
    margin-bottom: 8px;
    min-height: 36px;
  }
  .tools button {
    width: 36px;
    height: 36px;
  }
}
</style>
