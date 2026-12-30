<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { label } from "./economy.ts";
import { clock } from "./format.ts";
import { useStore } from "./store.ts";
const props = defineProps<{ kind: "overview" | "poi" | "order" | "driver"; id: string; title: string }>();
interface Series { key: string; label: string; unit: string; points: [number, number][] }
interface History { from: number; to: number; intervalSeconds: number; series: Series[] }
const { request, can } = useStore();
const shown = ref(false), seconds = ref(3600), metric = ref(""), history = shallowRef<History>(), failed = ref(false), pointed = ref<number>();
const periods = [[900, "15 min"], [3600, "1 hour"], [21600, "6 hours"], [86400, "24 hours"]] as const;
const plain: Record<string, string> = { availableOrders: "Jobs with cargo", companyAi: "Company trucks", players: "Players", sites: "Sites", orders: "All jobs", available: "Units left", total: "Units in the job", base: "Base pay", dayProfit: "Profit this game day", dayIncome: "Income this game day", dayCost: "Costs this game day", dayDelivered: "Delivered this game day", dayPassengers: "Passengers this game day", speed: "Speed", cargo: "Units on board" };
function nameOf(s: Series) {
  const [type, ...rest] = s.key.split("/"), item = label(rest.join("/"));
  return type === "in" ? item + " (used)" : type === "out" ? item + " (made)" : type === "progress" ? "Recipe " + item + " progress" : type === "load" || type === "fluid" ? item + " on board" : plain[s.key] ?? s.label;
}
// Positions, headings and raw speeds of recipes mean nothing as a chart.
const series = computed(() => (history.value?.series ?? []).filter((s) => s.points.length && !["x", "y", "heading"].includes(s.key) && !s.key.startsWith("rate/")));
const current = computed(() => series.value.find((s) => s.key === metric.value) ?? series.value.find((s) => ["availableOrders", "available", "dayProfit"].includes(s.key)) ?? series.value[0]);
watch([shown, () => props.id, seconds, request], ([on], _, cleanup) => {
  if (!on) return;
  const stop = new AbortController();
  let timer = 0;
  history.value = undefined;
  cleanup(() => { stop.abort(); clearTimeout(timer); });
  async function read() {
    try {
      const response = await request.value("history?" + new URLSearchParams({ kind: props.kind, id: props.id, seconds: String(seconds.value) }), { signal: AbortSignal.any([stop.signal, AbortSignal.timeout(12000)]) });
      if (!response.ok) throw Error();
      const data = await response.json() as History;
      if (stop.signal.aborted) return;
      if (!Array.isArray(data.series) || !(data.to > data.from)) throw Error();
      history.value = data;
      failed.value = false;
    } catch {
      if (!stop.signal.aborted) failed.value = true;
    } finally {
      if (!stop.signal.aborted) timer = window.setTimeout(read, 30000);
    }
  }
  void read();
});
const width = 340, height = 90;
const chart = computed(() => {
  const h = history.value, points = current.value?.points;
  if (!h || !points) return;
  const values = points.map((p) => p[1]), low = Math.min(0, ...values), high = Math.max(...values, low + 1);
  const x = (t: number) => ((t - h.from) / (h.to - h.from)) * width, y = (v: number) => height - 3 - ((v - low) / (high - low)) * (height - 6);
  let last = -Infinity;
  // A gap in the readings stays a gap in the line.
  const line = points.map(([t, v]) => { const move = t - last > h.intervalSeconds * 3; last = t; return (move ? "M" : "L") + x(t).toFixed(1) + "," + y(v).toFixed(1); }).join("");
  return { line, low, high, x, y };
});
const reading = computed(() => {
  const points = current.value?.points;
  if (!points) return;
  return pointed.value === undefined ? points.at(-1) : points.reduce((a, b) => Math.abs(a[0] - pointed.value!) <= Math.abs(b[0] - pointed.value!) ? a : b);
});
const number = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 1 });
function point(e: PointerEvent) {
  const box = (e.currentTarget as Element).getBoundingClientRect(), h = history.value!;
  pointed.value = h.from + ((e.clientX - box.left) / box.width) * (h.to - h.from);
}
</script>
<template>
  <details v-if="can('history')" class="mk-section mk-history" @toggle="shown = ($event.currentTarget as HTMLDetailsElement).open">
    <summary>{{ title }}</summary>
    <div class="mk-controls">
      <label v-if="series.length > 1" class="mk-field"><span class="mk-sr">Show</span><select :value="current?.key" @change="metric = ($event.target as HTMLSelectElement).value"><option v-for="s in series" :key="s.key" :value="s.key">{{ nameOf(s) }}</option></select></label>
      <label class="mk-field"><span class="mk-sr">Period</span><select v-model="seconds"><option v-for="[s, name] in periods" :key="s" :value="s">{{ name }}</option></select></label>
    </div>
    <template v-if="chart && reading && current">
      <p class="mk-line"><b>{{ nameOf(current) }}: {{ number(reading[1]) }} {{ current.unit }}</b><span>{{ clock(reading[0], true) }}</span></p>
      <svg :viewBox="`0 0 ${width} ${height}`" role="img" :aria-label="`${nameOf(current)} from ${number(chart.low)} to ${number(chart.high)} ${current.unit}. Now ${number(current.points.at(-1)![1])}.`" @pointermove="point" @pointerdown="point" @pointerleave="pointed = undefined">
        <line x1="0" :x2="width" :y1="chart.y(0)" :y2="chart.y(0)" stroke="#c9cfdd" />
        <path :d="chart.line" fill="none" stroke="#5b3bd3" stroke-width="2" stroke-linejoin="round" />
        <circle :cx="chart.x(reading[0])" :cy="chart.y(reading[1])" r="4" fill="#5b3bd3" stroke="#fff" stroke-width="2" />
      </svg>
      <p class="mk-line mk-fine"><span>{{ clock(history!.from) }}</span><span>0 to {{ number(chart.high) }} {{ current.unit }}</span><span>{{ clock(history!.to) }}</span></p>
    </template>
    <p v-else class="mk-fine">{{ failed ? "The chart did not load. Trying again." : history ? "Nothing was recorded in this period." : "Loading…" }}</p>
  </details>
</template>
