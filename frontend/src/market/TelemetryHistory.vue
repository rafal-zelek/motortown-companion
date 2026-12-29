<script setup lang="ts">
import {useMarketRequest} from "./session";
const request = useMarketRequest();
import { computed, ref, shallowRef, watch } from "vue";
import { label as cargoName } from "./economy";

const props = defineProps<{ kind: string; id: string }>();
type Sample = [number, number];
interface Series {
  key: string;
  label: string;
  unit: string;
  points: Sample[];
}
interface History {
  from: number;
  to: number;
  intervalSeconds: number;
  series: Series[];
}

const windowSeconds = ref(900);
const history = shallowRef<History>();
const metric = ref("");
const inspectedAt = ref<number>();
const failed = ref(false);
const checkedAt = ref(0);
const periods = [
  { seconds: 900, label: "15 min" },
  { seconds: 3600, label: "1 h" },
  { seconds: 21600, label: "6 h" },
  { seconds: 86400, label: "24 h" },
];
const formatTime = (seconds: number, precision = false) => new Date(seconds * 1000)
  .toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", ...(precision ? { second: "2-digit" } : {}) });
const formatNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
function metricName(series: Series) {
  const match = /^(?:in|out|load|fluid)\/(.+)$/.exec(series.key);
  if (!match || !series.label.endsWith(match[1])) return series.label;
  return series.label.slice(0, -match[1].length) + cargoName(match[1]);
}
const current = computed(() => history.value?.series.find(s => s.key === metric.value));
const points = computed(() => current.value?.points ?? []);
const latest = computed(() => points.value.at(-1));
const stale = computed(() => latest.value && history.value &&
  checkedAt.value - latest.value[0] > history.value.intervalSeconds * 2.5);
const measured = (value: number) => [formatNumber.format(value), current.value?.unit].filter(Boolean).join(" ");
watch([() => props.kind, () => props.id, windowSeconds], ([kind, id, seconds], _, cleanup) => {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  history.value = undefined;
  inspectedAt.value = undefined;
  failed.value = false;
  cleanup(() => { controller.abort(); clearTimeout(timer); });
  async function refresh() {
    try {
      const query = new URLSearchParams({ kind, id, seconds: String(seconds) });
      const response = await request("history?" + query, {
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
      });
      if (!response.ok) throw Error();
      const frame: History = await response.json();
      if (!Array.isArray(frame.series) || !(frame.to > frame.from) || !(frame.intervalSeconds > 0)) throw Error();
      if (controller.signal.aborted) return;
      history.value = frame;
      if (!frame.series.some(s => s.key === metric.value)) {
        const preferred: Record<string, string[]> = {
          overview: ["availableOrders"], route: ["available"], order: ["available"], driver: ["dayProfit", "speed", "cargo", "liquid"],
        };
        metric.value = (preferred[kind] ?? []).find(key => frame.series.some(s => s.key === key && s.points.length)) ??
          frame.series.find(s => s.points.length)?.key ?? "";
      }
      failed.value = false;
    } catch {
      if (!controller.signal.aborted) failed.value = true;
    } finally {
      if (!controller.signal.aborted) {
        checkedAt.value = Date.now() / 1000;
        timer = setTimeout(refresh, 15000);
      }
    }
  }
  if (id) void refresh();
}, { immediate: true });
watch(metric, () => { inspectedAt.value = undefined; });

// Every bar represents one observation at its original time. Missing intervals stay blank.
const width = 480, height = 60;
const chart = computed(() => {
  const frame = history.value;
  if (!frame || !points.value.length) return;
  let low = 0, high = 0;
  for (const [, value] of points.value) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  const span = frame.to - frame.from;
  const x = (time: number) => (time - frame.from) / span * width;
  const y = (value: number) => height - 2 - (value - low) / (high - low || 1) * (height - 4);
  const baseline = y(0);
  const bars = points.value.map(([time, value]) => {
    const top = value === 0 ? baseline - 1 : y(value);
    return 'M' + x(time).toFixed(2) + ',' + baseline.toFixed(2) + 'V' + top.toFixed(2);
  }).join('');
  return { low, high, x, bars, thickness: Math.max(0.65, Math.min(12, width * frame.intervalSeconds / span * 0.7)) };
});
function nearest(time: number) {
  const samples = points.value;
  let left = 0, right = samples.length - 1;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (samples[middle][0] < time) left = middle + 1;
    else right = middle;
  }
  return left > 0 && time - samples[left - 1][0] < samples[left][0] - time ? left - 1 : left;
}
const inspectedIndex = computed(() => inspectedAt.value === undefined || !points.value.length
  ? points.value.length - 1 : nearest(inspectedAt.value));
const reading = computed(() => points.value[inspectedIndex.value]);
function inspect(event: PointerEvent) {
  const frame = history.value;
  if (!frame || !points.value.length) return;
  const bounds = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
  const time = frame.from + (event.clientX - bounds.left) / bounds.width * (frame.to - frame.from);
  inspectedAt.value = points.value[nearest(time)][0];
}
function keypress(event: KeyboardEvent) {
  const last = points.value.length - 1;
  if (last < 0) return;
  const next = { ArrowLeft: Math.max(0, inspectedIndex.value - 1), ArrowRight: Math.min(last, inspectedIndex.value + 1), Home: 0, End: last }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  inspectedAt.value = next === last ? undefined : points.value[next][0];
}
</script>

<template>
  <section class="telemetry-history" aria-label="Telemetry history">
    <div class="history-header">
      <select v-if="history?.series.length" v-model="metric" class="history-metric" aria-label="History metric">
        <option v-for="s in history.series" :key="s.key" :value="s.key">{{ metricName(s) }}{{ s.unit ? ' (' + s.unit + ')' : '' }}</option>
      </select>
      <select v-model="windowSeconds" aria-label="History time window">
        <option v-for="period in periods" :key="period.seconds" :value="period.seconds">{{ period.label }}</option>
      </select>
    </div>
    <template v-if="history?.series.length">
      <template v-if="chart && reading">
        <div class="readout">
          <strong>{{ measured(reading[1]) }}</strong>
          <time :datetime="new Date(reading[0] * 1000).toISOString()" :title="new Date(reading[0] * 1000).toLocaleString()">
            {{ formatTime(reading[0], true) }}
          </time>
        </div>
        <div class="plot">
          <div class="scale"><span>{{ formatNumber.format(chart.high) }}</span><span v-if="chart.low !== chart.high">{{ formatNumber.format(chart.low) }}</span></div>
          <svg :viewBox="'0 0 ' + width + ' ' + height" preserveAspectRatio="none"
            tabindex="0" role="slider" :aria-label="current ? metricName(current) + ' history samples' : 'History samples'"
            aria-valuemin="1" :aria-valuemax="points.length" :aria-valuenow="inspectedIndex + 1"
            :aria-valuetext="measured(reading[1]) + ', ' + formatTime(reading[0], true)"
            @keydown="keypress" @pointerdown="inspect" @pointermove="inspect" @pointerleave="inspectedAt = undefined" @blur="inspectedAt = undefined">
            <path :d="chart.bars" fill="none" stroke="#127d78" :stroke-width="chart.thickness" />
            <line v-if="inspectedAt !== undefined" :x1="chart.x(reading[0])" :x2="chart.x(reading[0])" y1="0" :y2="height" stroke="#293e50" stroke-dasharray="3 2" vector-effect="non-scaling-stroke" />
          </svg>
          <div class="times"><span>{{ formatTime(history.from) }}</span><span>{{ formatTime(history.to) }}</span></div>
        </div>
      </template>
    </template>
    <p v-if="failed">History feed unavailable<span v-if="history"> · showing last response</span>.</p>
    <p v-else-if="!history">Loading samples…</p>
    <p v-else-if="!reading">No samples in this window.</p>
    <p v-else-if="stale && latest">Last sample at {{ formatTime(latest[0], true) }}.</p>
  </section>
</template>

<style scoped>
.telemetry-history { min-width:0; border-top:1px solid #d5e0e6; padding:8px 0; color:#203446; font-size:12px; }
.history-header,.readout,.times { display:flex; align-items:baseline; justify-content:space-between; gap:8px; }
.history-header { margin-bottom:5px; }
select { min-width:0; max-width:100%; padding:3px 6px; font:inherit; border:1px solid #bdcdd5; border-radius:5px; background:white; color:#174e59; }
.history-metric { flex:1; }
.readout,.scale,.times { font-variant-numeric:tabular-nums; }
.readout strong { color:#126c67; }
time,p,.scale,.times { color:#496077; }
p { margin:5px 0 0; }
.plot { display:grid; grid-template-columns:auto minmax(0,1fr); column-gap:5px; margin-top:4px; }
.plot svg { display:block; width:100%; height:58px; background:linear-gradient(to bottom,#eef5f5,#fbfdfd); border-bottom:1px solid #cad9db; cursor:crosshair; }
.plot svg:focus-visible { outline:2px solid #147570; }
.scale { display:flex; flex-direction:column; justify-content:space-between; align-items:end; }
.scale,.times { font-size:10px; }
.times { grid-column:2; margin-top:2px; }
</style>
