<script setup lang="ts">
import { computed, ref, onMounted } from "vue";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Undo2,
  Boxes,
  MapPin,
  Truck,
  TrendingUp,
} from "@lucide/vue";
import { bundle, candidates, rank, vehicles, goals, type Action } from "./dispatch";
import type { Snapshot } from "./economy";

const jobs = ref<ReturnType<typeof candidates>>([]);
const goal = ref<keyof typeof goals>("hourly"),
  vehicle = ref<keyof typeof vehicles>("Pickup"),
  region = ref("Gangjung");
const history = ref<Action[]>([]);
const status = ref("Loading saved routes…");
const selected = ref("");
const summary = ref<HTMLElement>();
function choose(id: string) {
  selected.value = id;
  summary.value?.scrollIntoView({ block: "nearest" });
}
const ranked = computed(() =>
  rank(
    jobs.value.filter((j) => j.region === region.value),
    vehicle.value,
    goal.value,
    history.value,
  ),
);
const bundles = computed(() => bundle(ranked.value, vehicles[vehicle.value]));
const mapBounds = computed(() => {
  const points = bundles.value.flatMap((b) => [b.from, b.to]);
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  return { minX: Math.min(...xs, 0), maxX: Math.max(...xs, 1), minY: Math.min(...ys, 0), maxY: Math.max(...ys, 1) };
});
function mapX(x: number) { const b = mapBounds.value; return 24 + ((x - b.minX) / (b.maxX - b.minX || 1)) * 332; }
function mapY(y: number) { const b = mapBounds.value; return 24 + (1 - (y - b.minY) / (b.maxY - b.minY || 1)) * 172; }
const pick = computed(
  () => ranked.value.find((j) => j.id === selected.value) ?? ranked.value[0],
);
const format = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 1 });
function simulate() {
  const j = pick.value;
  if (!j) return;
  history.value.push({
    id: j.id,
    bin: j.bin,
    net: j.net,
    minutes: j.minutes,
    qty: j.qty,
  });
  selected.value = "";
}
onMounted(async () => {
  try {
    const snapshot: Snapshot = await (
      await fetch("/market-snapshot.json", { cache: "no-store" })
    ).json();
    jobs.value = candidates(snapshot);
    status.value =
      "Saved routes & stock · " +
      new Date(snapshot.timestamp).toLocaleString("en-GB", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
  } catch {
    status.value = "Saved routes unavailable";
  }
});
</script>
<template>
  <main>
    <header>
      <a href="/?market#opportunities"><ArrowLeft :size="17" />Supply network</a
      ><b>MOCK • 02</b>
    </header>
    <h1>What should I haul?</h1>
    <p>{{ status }} · <b>dump-backed stock, routes and capacities</b></p>
    <div class="filters">
      <label
        >Destination<select v-model="region" @change="selected = ''">
          <option>Gangjung</option>
          <option>Seoguipo</option>
        </select></label
      >
      <label
        >Vehicle<select v-model="vehicle" @change="selected = ''">
          <option v-for="(kg, name) in vehicles" :key="name" :value="name">
            {{ name }} · {{ format(kg) }} kg
          </option>
        </select></label
      >
    </div>
    <nav>
      <button
        v-for="(label, id) in goals"
        :key="id"
        :aria-pressed="goal === id"
        @click="
          goal = id;
          selected = '';
        "
      >
        {{ label }}
      </button>
    </nav>
    <section v-if="history.length" class="ledger">
      <strong
        >{{ history.length }} simulated ·
        {{ format(history.reduce((s, j) => s + j.net, 0)) }} cr net</strong
      ><button
        @click="
          history.pop();
          selected = '';
        "
      >
        <Undo2 :size="15" />Undo
      </button>
    </section>
    <div class="layout" v-if="pick">
      <article ref="summary">
        <div class="eyebrow">
          <span>{{ pick === ranked[0] ? "TOP PICK" : "YOUR PICK" }}</span>
          {{ pick.link.km.toFixed(1) }} km · {{ pick.minutes }} min
        </div>
        <h2>{{ pick.qty }} × {{ pick.cargo }}</h2>
        <div class="point"><Boxes :size="17" />{{ pick.link.from.name }}</div>
        <div class="point"><MapPin :size="17" />{{ pick.link.to.name }}</div>
        <div class="metrics">
          <div>
            <small>Net profit</small><strong>{{ format(pick.net) }} cr</strong>
          </div>
          <div>
            <small>Hourly rate</small
            ><strong>{{ format(pick.hourly) }} cr/h</strong>
          </div>
        </div>
        <p>{{ format(pick.payout) }} cr payout − {{ pick.cost }} cr costs</p>
        <div class="line">
          <Truck :size="16" />Payload
          <b>{{ format(pick.mass) }} / {{ format(vehicles[vehicle]) }} kg</b>
        </div>
        <small class="source">Mass source: {{ pick.weightSource === "dump" ? "game dump" : "cargo fallback" }}</small>
        <div class="bar">
          <i :style="{ width: (pick.mass / vehicles[vehicle]) * 100 + '%' }" />
        </div>
        <div class="line">
          <TrendingUp :size="16" />Local stock
          <b
            >{{ pick.stock }} <ArrowRight :size="14" />
            {{ pick.stock + pick.qty }} / {{ pick.capacity }}</b
          >
        </div>
        <div class="bar stock">
          <i :style="{ width: (pick.stock / pick.capacity) * 100 + '%' }" /><i
            :style="{ width: (pick.qty / pick.capacity) * 100 + '%' }"
          />
        </div>
        <p>
          {{
            pick.gain
              ? "+" + format(pick.gain) + " percentage points toward 50% stock."
              : "Already above the local supply target."
          }}
        </p>
        <button class="deliver" @click="simulate">
          <Check :size="18" />Simulate delivery
        </button>
      </article>
      <aside>
        <h3>{{ ranked.length }} trips · {{ goals[goal] }}</h3>
        <button
          v-for="(j, i) in ranked"
          :key="j.id"
          class="row"
          :aria-pressed="j === pick"
          @click="choose(j.id)"
        >
          <span>{{ i + 1 }}</span>
          <div>
            {{ j.qty }} × {{ j.cargo
            }}<small>{{ j.link.from.name }} → {{ j.link.to.name }}</small>
          </div>
          <b>{{
            goal === "gain"
              ? "+" + format(j.gain) + " pp"
              : goal === "mass"
                ? format((j.mass / vehicles[vehicle]) * 100) + "%"
                : format(j.hourly) + " cr/h"
          }}</b>
        </button>
      </aside>
    </div>
    <section v-if="bundles.length" class="bundle-panel">
      <div class="bundle-head"><h2>Same-direction bundles</h2><small>{{ bundles.length }} grouped routes · one capacity budget</small></div>
      <div class="bundle-grid">
        <svg class="route-map" viewBox="0 0 380 220" role="img" aria-label="Grouped route map">
          <path v-for="b in bundles" :key="b.id" :d="`M ${mapX(b.from.x)} ${mapY(b.from.y)} L ${mapX(b.to.x)} ${mapY(b.to.y)}`" />
          <circle v-for="b in bundles" :key="b.id + '-from'" :cx="mapX(b.from.x)" :cy="mapY(b.from.y)" r="5" />
          <circle v-for="b in bundles" :key="b.id + '-to'" :cx="mapX(b.to.x)" :cy="mapY(b.to.y)" r="5" />
        </svg>
        <div class="bundle-list">
          <article v-for="b in bundles" :key="b.id" class="bundle">
            <strong>{{ b.from.name }} → {{ b.to.name }}</strong>
            <small>{{ b.km.toFixed(1) }} km · {{ format(b.mass) }} / {{ format(b.capacity) }} kg · {{ format(b.net) }} cr net</small>
            <ul><li v-for="item in b.items" :key="item.id">{{ item.qty }} × {{ item.cargo }}</li></ul>
          </article>
        </div>
      </div>
    </section>
    <p v-else-if="jobs.length">
      No loads fit this profile and remaining storage. Try another vehicle or
      destination.
    </p>
    <footer>
      Routes, quantities, distance, inventory and storage limits come from the
      saved game dump. Pay, time, costs and vehicle profiles remain examples
      until their runtime fields are exported. “Grow region” ranks stock added
      up to a 50% target per item, not population growth. Changes stay on this
      page.
    </footer>
  </main>
</template>
<style scoped>
:global(body) {
  margin: 0;
  background: #f3f5f8;
}
main,
main * {
  box-sizing: border-box;
}
main {
  max-width: 980px;
  margin: auto;
  padding: 24px;
  color: #152940;
  font: 15px/1.35 system-ui;
}
header,
a,
nav,
button,
.eyebrow,
.point,
.line,
.line b,
.ledger {
  display: flex;
  align-items: center;
  gap: 8px;
}
header,
.eyebrow,
.ledger {
  justify-content: space-between;
}
header b,
.eyebrow span {
  letter-spacing: 1px;
  font-size: 11px;
  color: #723c0a;
  padding: 5px 10px;
  background: #ffe5ad;
  border-radius: 20px;
}
a {
  color: #344e62;
  text-decoration: none;
  font-weight: 650;
  font-size: 14px;
}
h1,
h2,
h3,
p {
  margin: 0;
}
h1 {
  font-size: clamp(23px, 5vw, 36px);
  letter-spacing: -0.04em;
  margin-top: 16px;
}
p,
small,
footer,
label {
  font-size: 13px;
  color: #526881;
}
.filters,
.metrics,
.layout {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-top: 16px;
}
select,
button {
  font: inherit;
  color: inherit;
  cursor: pointer;
  background: white;
  border: none;
  border-radius: 10px;
  font-weight: 650;
  justify-content: center;
}
select {
  display: block;
  color: #182f46;
  padding: 10px 6px;
  margin-top: 5px;
  width: 100%;
  height: 43px;
  border: 1px solid #d6dee6;
}
nav {
  background: #e2e8ef;
  padding: 4px;
  border-radius: 14px;
  margin: 12px 0;
  gap: 2px;
}
nav button {
  flex: 1;
  background: none;
  min-height: 42px;
  padding: 4px;
  font-size: 14px;
}
nav button[aria-pressed="true"] {
  color: white;
  background: #193956;
}
.ledger {
  color: #07645b;
  font-size: 13px;
}
.ledger button {
  padding: 9px;
}
article {
  background: #102944;
  color: white;
  border-radius: 22px;
  padding: 22px;
  align-self: start;
}
.eyebrow,
.point,
article p,
article small {
  color: #bad0e6;
}
.eyebrow {
  font-size: 13px;
}
.eyebrow span {
  background: #b3f6e2;
  color: #035246;
  font-weight: bold;
}
h2 {
  font-size: 25px;
  margin: 13px 0 7px;
  letter-spacing: -0.03em;
}
.point {
  font-size: 14px;
  margin: 4px 0;
}
.point svg {
  color: #62e8c9;
  flex: none;
}
.metrics {
  border-top: 1px solid #38516d;
  padding-top: 12px;
}
strong,
small {
  display: block;
}
.metrics strong {
  font-size: clamp(16px, 4vw, 22px);
  letter-spacing: -0.035em;
}
article p {
  margin-top: 5px;
  font-size: 12px;
}
.line {
  font-size: 14px;
  margin-top: 16px;
}
.line b {
  margin-left: auto;
  gap: 4px;
}
.bar {
  margin-top: 6px;
  border-radius: 6px;
  background: #395371;
  height: 8px;
  display: flex;
  overflow: hidden;
  position: relative;
}
i {
  background: #72c3ff;
}
.stock i {
  background: #a2b3c4;
}
.stock i + i,
.deliver {
  background: #5deac4;
}
.stock:after {
  content: "";
  position: absolute;
  left: 50%;
  height: 100%;
  width: 2px;
  background: white;
}
.deliver {
  height: 46px;
  color: #0f3041;
  width: 100%;
  margin-top: 16px;
}
aside {
  min-width: 0;
}
h3 {
  margin: 4px 0 10px;
  font-size: 16px;
}
.row {
  width: 100%;
  margin-bottom: 7px;
  justify-content: start;
  padding: 12px;
  text-align: left;
  border: 2px solid transparent;
  font-size: 14px;
}
.row[aria-pressed="true"] {
  border-color: #168574;
  background: #e6fcf6;
}
.row span {
  color: #758596;
  font-size: 12px;
  min-width: 16px;
}
.row b {
  margin-left: auto;
  white-space: nowrap;
  font-size: 13px;
  color: #07695e;
}
.row small {
  font-weight: 450;
  margin-top: 3px;
  font-size: 12px;
}
aside {
  max-height: 490px;
  overflow: auto;
}
footer {
  padding-top: 18px;
  line-height: 1.55;
}
.bundle-panel { margin-top: 18px; background: white; border: 1px solid #d6dee6; border-radius: 18px; padding: 16px; }
.bundle-head { display:flex; justify-content:space-between; align-items:baseline; gap:10px; }
.bundle-head h2 { font-size: 19px; margin:0; }
.bundle-grid { display:grid; grid-template-columns: 380px minmax(0,1fr); gap:16px; margin-top:12px; }
.route-map { width:100%; min-height:180px; background: #edf5f2; border-radius:12px; }
.route-map path { stroke:#147b72; stroke-width:2.5; opacity:.72; }
.route-map circle { fill:#ff8b38; stroke:white; stroke-width:2; }
.bundle-list { display:grid; gap:8px; align-content:start; }
.bundle { border:1px solid #dbe5ea; border-radius:12px; padding:10px; }
.bundle strong { display:block; font-size:13px; }
.bundle small { display:block; margin-top:3px; }
.bundle ul { margin:7px 0 0; padding-left:18px; font-size:12px; }
.source { color: #bad0e6; margin-top: 4px; }
@media (max-width: 680px) {
  main {
    padding: 14px;
  }
  .layout {
    grid-template-columns: 1fr;
    margin-top: 10px;
  }
  article {
    padding: 16px;
  }
  nav button {
    font-size: 12px;
  }
  .filters,
  .metrics {
    gap: 7px;
  }
  aside {
    max-height: none;
  }
  .bundle-grid { grid-template-columns: 1fr; }
}
</style>
