<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, provide, ref, watch } from "vue";
import { ArrowLeft, Factory, Info, Package, Truck } from "@lucide/vue";
import MarketMap from "./MarketMap.vue";
import EmptyState from "./EmptyState.vue";
import JobList from "./JobList.vue";
import JobPage from "./JobPage.vue";
import SiteList from "./SiteList.vue";
import SitePage from "./SitePage.vue";
import DriverList from "./DriverList.vue";
import DriverPage from "./DriverPage.vue";
import ServerPage from "./ServerPage.vue";
import { duration, kilometres } from "./format.ts";
import { navigateKey } from "./navigate.ts";
import { hosted as hostedBuild } from "../hosted.ts";
import type { Hit, Scene, SceneSite, Tone } from "./scene.ts";
import type { XY } from "./places.ts";
import type { PlanLeg } from "./supplyPlan.ts";
import { useRoute, type OpenKind, type View } from "./route.ts";
import type { Session } from "./session.ts";
import { regions as regionSpots } from "./regions.ts";
import { provideStore } from "./store.ts";
import "../map.css";
import "./market.css";

/** `start` pins the first page and keeps the address alone, and `hosted` overrides the build, for Storybook. */
const props = withDefaults(defineProps<{ session: Session; start?: string; hosted?: boolean }>(), { hosted: hostedBuild });
const store = provideStore(props.session);
const { state, age, frame, jobs, shownJobs, sites, drivers, towns, name } = store;
const { route, open, show, back } = useRoute(props.start);
const phone = new URLSearchParams(location.search).has("phone");
// `map` names the GPS map: a public site may send the bare `/` to Market.
const gps = phone ? "/?map&phone" : "/?map";
const plan = ref<PlanLeg[]>([]), regions = ref(false), info = ref(false), jobLimit = ref(25);

const narrow = ref(innerWidth <= 740), tall = ref(innerHeight);
const map = ref<InstanceType<typeof MarketMap>>(), sheet = ref<HTMLElement>(), page = ref<HTMLElement>();
const views: { id: View; title: string; icon: typeof Package }[] = [
  { id: "jobs", title: "Jobs", icon: Package }, { id: "sites", title: "Sites", icon: Factory }, { id: "drivers", title: "Drivers", icon: Truck },
];

// The phone sheet has three heights: only the header, half, and nearly full.
const tabBar = 64, snaps = { low: 64, half: 0.5, full: 0.9 };
const snap = ref<keyof typeof snaps>("half"), dragged = ref<number>();
const heightOf = (s: keyof typeof snaps) => s === "low" ? snaps.low : Math.round((tall.value - tabBar) * snaps[s]);
const sheetHeight = computed(() => dragged.value ?? heightOf(snap.value));
const mapBottom = computed(() => narrow.value ? tabBar + Math.min(heightOf(snap.value), heightOf("half")) : 0);
let grab: { y: number; height: number; moved: boolean } | undefined;
function dragStart(e: PointerEvent) {
  if (!narrow.value || (e.target as HTMLElement).closest("a, button:not(.mk-handle)")) return;
  grab = { y: e.clientY, height: sheetHeight.value, moved: false };
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function dragMove(e: PointerEvent) {
  if (!grab) return;
  if (Math.abs(e.clientY - grab.y) > 5) grab.moved = true;
  if (grab.moved) dragged.value = Math.max(snaps.low, Math.min(heightOf("full"), grab.height + grab.y - e.clientY));
}
function dragEnd(e: PointerEvent) {
  if (!grab) return;
  if (grab.moved && dragged.value !== undefined) {
    // A short pull is enough to go one step in its direction.
    const pull = grab.y - e.clientY, order = ["low", "half", "full"] as const;
    const near = order.reduce((a, b) => Math.abs(heightOf(a) - dragged.value!) < Math.abs(heightOf(b) - dragged.value!) ? a : b);
    snap.value = near === snap.value && Math.abs(pull) > 40 ? order[Math.max(0, Math.min(2, order.indexOf(near) + Math.sign(pull)))] : near;
  } else if (e.type === "pointerup") step();
  dragged.value = undefined;
  grab = undefined;
}
const step = () => { snap.value = snap.value === "half" ? "full" : "half"; };

const job = computed(() => route.value.open?.kind === "job" ? jobs.value.find((j) => String(j.id) === route.value.open!.id) : undefined);
const site = computed(() => route.value.open?.kind === "site" ? sites.value.find((s) => s.id === route.value.open!.id) : undefined);
const driver = computed(() => route.value.open?.kind === "driver" ? drivers.value.find((d) => d.id === route.value.open!.id) : undefined);
const siteJobs = computed(() => site.value ? shownFor(site.value.id) : []);
function shownFor(id: string) {
  return jobs.value.filter((j) => j.load > 0 && (j.from === id || j.to === id)).sort((a, b) => b.need - a.need || (b.perHour ?? 0) - (a.perHour ?? 0)).slice(0, 12);
}

const spot = (id: string): XY | undefined => { const p = frame.value?.Points[id]; return p && { x: p.X, y: p.Y }; };
const scene = computed<Scene>(() => {
  const { view, open: page } = route.value, tones = new Map<string, [Tone, number]>();
  const lines: Scene["lines"] = [];
  const addLine = (id: string, from: string, to: string, strong: boolean, text?: string, waiting = false) => {
    const a = spot(from), b = spot(to);
    if (a && b) lines.push({ id, from: a, to: b, strong, text, waiting });
  };
  if (job.value) {
    addLine(String(job.value.id), job.value.from, job.value.to, true, kilometres(job.value.km));
    tones.set(job.value.from, ["pickup", 101]).set(job.value.to, ["drop", 100]);
  } else if (site.value) {
    if (plan.value.length) plan.value.forEach((l, i) => {
      addLine("plan" + i, l.from, l.to, true, String(i + 1), !l.order);
      for (const id of [l.from, l.to]) tones.set(id, [store.health.value.get(id)?.state === "stopped" ? "stopped" : "stop", 60]);
    });
    else for (const j of siteJobs.value) {
      addLine(String(j.id), j.from, j.to, false);
      tones.set(j.from === site.value.id ? j.to : j.from, ["stop", 40]);
    }
    tones.set(site.value.id, ["chosen", 102]);
  } else if (!page && view === "jobs") {
    shownJobs.value.slice(0, narrow.value ? 6 : 10).forEach((j, i) => {
      addLine(String(j.id), j.from, j.to, i === 0);
      for (const id of [j.from, j.to]) if (!tones.has(id)) tones.set(id, ["stop", i < 5 ? 40 - i : 0]);
    });
  }
  const result: SceneSite[] = sites.value.map((s) => {
    const [tone, rank] = tones.get(s.id) ?? (view === "sites" && !page && s.health.state !== "store"
      ? [s.health.state, s.health.state === "stopped" ? 20 : s.health.state === "slowed" ? 10 : 0] as const : ["plain", 0] as const);
    return { id: s.id, name: s.name, x: s.x, y: s.y, tone, rank, minor: s.home && !tones.has(s.id) };
  });
  return {
    sites: result, lines,
    trucks: drivers.value.map((d) => ({
      id: d.id, title: d.title, x: d.x, y: d.y, heading: d.heading, ai: d.kind === "ai", alert: d.status === "stuck", chosen: d.id === driver.value?.id,
      rank: d.id === driver.value?.id ? 103 : view === "drivers" && !page ? (d.status === "stuck" ? 30 : 25) : 0,
    })),
    regions: regions.value ? new Map([...towns.value.values()].map((t) => [t.name, "pay +" + (t.payment_bonus ?? "?")])) : undefined,
  };
});

const focusPoints = computed((): XY[] => {
  if (job.value) return [spot(job.value.from)!, spot(job.value.to)!];
  if (site.value) {
    const others = plan.value.length ? plan.value.flatMap((l) => [l.from, l.to]) : siteJobs.value.slice(0, 6).flatMap((j) => [j.from, j.to]);
    return [site.value, ...others.flatMap((id) => spot(id) ?? [])];
  }
  if (driver.value) return [driver.value];
  if (route.value.view === "drivers" && drivers.value.length) return drivers.value;
  const known = sites.value.filter((s) => !s.home);
  return known.length ? known : regionSpots.map((r) => r.center);
});
const fit = (smooth = true) => map.value?.frame(focusPoints.value, smooth);

let opener: string | undefined;
function go(kind: OpenKind, id: string) {
  info.value = false;
  opener = kind + "/" + id;
  open(kind, id);
}
provide(navigateKey, {
  open: go, back,
  plan: (legs) => { plan.value = legs; void nextTick(() => fit()); },
  jobsNear(id, ai) { store.jobsNear(id, ai); show("jobs"); },
  hosted: props.hosted,
  gps: (id) => { const p = spot(id); return p && gps + "&pickup=" + Math.round(p.x) + "," + Math.round(p.y); },
});
function choose(view: View) {
  info.value = false;
  show(view);
  if (snap.value === "low") snap.value = "half";
}
function pick(hit: Hit | undefined) {
  if (hit && !hit.id.startsWith("plan")) go(hit.kind, hit.id);
}
const routeKey = computed(() => route.value.open ? route.value.open.kind + "/" + route.value.open.id : route.value.view);
watch(routeKey, (key, before) => {
  plan.value = [];
  if (route.value.open && snap.value !== "half") snap.value = "half";
  void nextTick(() => {
    if (route.value.open) page.value?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    else if (before?.includes("/") && opener) sheet.value?.querySelector<HTMLElement>(`[data-open="${CSS.escape(opener)}"]`)?.focus({ preventScroll: true });
    if (route.value.open || route.value.view === "drivers" || before?.includes("/")) fit();
  });
});
watch([() => !!frame.value, () => !!(job.value || site.value || driver.value)], ([ready], [was]) => {
  if (ready) void nextTick(() => fit(was));
});
watch(() => store.sort.value + JSON.stringify(store.filter), () => { jobLimit.value = 25; });
const resized = () => { narrow.value = innerWidth <= 740; tall.value = innerHeight; void nextTick(() => fit(false)); };
const escape = (e: KeyboardEvent) => {
  if (e.key !== "Escape" || (e.target as HTMLElement).closest("input, select")) return;
  if (info.value) info.value = false;
  else if (route.value.open) back();
};
watch(state, (now) => { if (now === "offline") snap.value = "full"; });
watch(() => !!frame.value, (ready) => { if (ready) snap.value = "half"; });
onMounted(() => { fit(false); window.addEventListener("resize", resized); window.addEventListener("keydown", escape); });
onUnmounted(() => { window.removeEventListener("resize", resized); window.removeEventListener("keydown", escape); });

const chip = computed(() => state.value === "live" ? "Live" : state.value === "stale" ? duration(age.value) + " old" : state.value === "connecting" ? "Connecting" : "No data");
const missing = computed(() => ({ job: "This job is gone. It was finished or taken off the board.", site: "This site is not on this server.", driver: "This truck is not reporting a position now." })[route.value.open?.kind ?? "job"]);
</script>
<template>
  <div class="mk">
    <MarketMap ref="map" v-model:regions="regions" :scene="scene" :left="narrow ? 0 : 424" :bottom="mapBottom" @pick="pick" @fit="fit()" />
    <div ref="sheet" class="mk-sheet" :class="{ dragging: dragged !== undefined }" :style="narrow ? { height: sheetHeight + 'px' } : undefined">
      <div class="mk-head" @pointerdown="dragStart" @pointermove="dragMove" @pointerup="dragEnd" @pointercancel="dragEnd">
        <button v-if="narrow" class="mk-handle" :aria-label="snap === 'full' ? 'Make the panel smaller' : 'Make the panel larger'" :aria-expanded="snap === 'full'"
          @keydown.enter.prevent="step" @keydown.space.prevent="step"><i /></button>
        <a class="mk-home" :href="gps" aria-label="Back to the GPS map" title="Back to the GPS map"><ArrowLeft :size="20" /><span>Map</span></a>
        <h1>Market</h1>
        <span v-if="session.demo || store.connection.value.serverId === 'demo-jeju'" class="mk-tag mk-tag-demo">Demo</span>
        <button class="mk-chip" :class="state" :aria-pressed="info" :aria-label="'Server data: ' + chip + '. Show details'" @click="info = !info; if (snap === 'low') snap = 'half'">
          <i />{{ chip }}<Info :size="16" />
        </button>
      </div>
      <nav class="mk-tabs" aria-label="Market views">
        <button v-for="v in views" :key="v.id" :disabled="!frame" :aria-current="route.view === v.id && !info ? 'page' : undefined" @click="choose(v.id)">
          <component :is="v.icon" :size="20" />{{ v.title }}
        </button>
      </nav>
      <p v-if="state === 'stale'" class="mk-banner" role="status"><b>Not up to date.</b> The server stopped answering. This is how things were {{ duration(age) }} ago.</p>
      <div v-if="info" class="mk-scroll"><ServerPage @close="info = false" /></div>
      <div v-else-if="!frame" class="mk-scroll"><EmptyState :gps="gps" :phone="phone" /></div>
      <template v-else>
        <div v-if="route.open" :key="routeKey" ref="page" class="mk-scroll mk-page">
          <button class="mk-back" @click="back"><ArrowLeft :size="18" />Back</button>
          <JobPage v-if="job" :job="job" />
          <SitePage v-else-if="site" :key="site.id" :site="site" />
          <DriverPage v-else-if="driver" :key="driver.id" :driver="driver" />
          <div v-else class="mk-empty"><h2 tabindex="-1">Nothing to show</h2><p>{{ missing }}</p></div>
        </div>
        <div v-for="v in views" v-show="!route.open && route.view === v.id" :key="v.id" class="mk-scroll">
          <JobList v-if="v.id === 'jobs'" v-model:limit="jobLimit" />
          <SiteList v-else-if="v.id === 'sites'" />
          <DriverList v-else />
        </div>
      </template>
    </div>
  </div>
</template>
