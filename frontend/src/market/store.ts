import { computed, inject, onMounted, onUnmounted, provide, reactive, ref, shallowRef, watch, type InjectionKey } from "vue";
import type { Feature } from "./client.ts";
import type { Driver, DriverFrame } from "./drivers.ts";
import { withRecipes, type Snapshot } from "./economy.ts";
import { filterJobs, listJobs, sortJobs, type JobFilter, type JobSort } from "./jobs.ts";
import { siteHealth } from "./opportunities.ts";
import { driverOrder, driverState, isHome, nearestSite, siteNames, type XY } from "./places.ts";
import { regionAt, type Town } from "./regions.ts";
import type { Session } from "./session.ts";

const emptyFilter = (): JobFilter => ({ search: "", cargo: "", trailer: "", maxKm: 0, readyOnly: true, aiOnly: false, easyOnly: false });
const saved = (() => {
  try { return JSON.parse(localStorage.getItem("market:truck") ?? "{}") as { trailer?: string; capacity?: number; sort?: JobSort }; }
  catch { return {}; }
})();

/** Polls the server and derives everything the views show. */
function createStore(session: Session) {
  const { connection, request } = session;
  const frame = shallowRef<Snapshot>(), driverFrame = shallowRef<DriverFrame>(), towns = shallowRef(new Map<string, Town>());
  // Ages count from the moment a new reading arrived here, so a wrong clock on a phone does no harm.
  const frameAt = ref(0), driversAt = ref(0), now = ref(Date.now()), failed = ref(false);
  const age = computed(() => Math.max(0, (now.value - frameAt.value) / 1000));
  const can = (feature: Feature) => !connection.value.trouble && (connection.value.status?.capabilities[feature].available ?? true);

  const state = computed(() => {
    if (frame.value) return !connection.value.trouble && can("official") && age.value < 20 ? "live" as const : "stale" as const;
    if (connection.value.trouble && connection.value.trouble !== "connecting") return "offline" as const;
    return failed.value || !can("official") && connection.value.trouble !== "connecting" ? "offline" as const : "connecting" as const;
  });

  const names = computed(() => siteNames(frame.value?.Points ?? {}));
  const name = (id: string) => names.value.get(id) ?? "Unknown site";
  const health = computed(() => new Map(Object.entries(frame.value?.Points ?? {}).map(([id, p]) => [id, siteHealth(p)])));
  const sites = computed(() => Object.entries(frame.value?.Points ?? {}).map(([id, p]) => ({
    id, name: name(id), x: p.X, y: p.Y, home: isHome(name(id)), health: health.value.get(id)!, point: p,
  })));

  const stoppedSince = new Map<string, { x: number; y: number; at: number }>();
  const drivers = computed(() => {
    if (!driverFrame.value || now.value - driversAt.value > 20000) return [];
    const places = sites.value.filter((s) => !s.home);
    return driverFrame.value.drivers
      .filter((d) => can(d.kind === "player" ? "players" : "companyFleet"))
      .map((d) => {
        const nearest = nearestSite(d, places);
        const status = driverState(d, nearest?.km ?? 0);
        const since = stoppedSince.get(d.id);
        return { ...d, title: d.kind === "player" ? d.name : d.vehicle || d.name, nearest, status, still: since && now.value - since.at > 60000 ? (now.value - since.at) / 1000 : 0 };
      })
      .sort((a, b) => driverOrder.indexOf(a.status) - driverOrder.indexOf(b.status) || a.title.localeCompare(b.title, "en", { numeric: true }));
  });

  const filter = reactive(emptyFilter());
  if (saved.trailer) filter.trailer = saved.trailer;
  const sort = ref<JobSort>(saved.sort ?? "hour"), capacity = ref<number | undefined>(saved.capacity);
  const startId = ref("");
  watch([() => filter.trailer, capacity, sort], ([trailer, units, by]) => {
    localStorage.setItem("market:truck", JSON.stringify({ trailer, capacity: units, sort: by === "near" ? "hour" : by }));
  });
  // A driver that stops reporting keeps the last place, so the list does not reorder itself.
  const startSpot = computed<(XY & { id: string; name: string }) | undefined>((old) => {
    const id = startId.value;
    if (!id) return;
    const d = drivers.value.find((x) => x.id === id);
    if (d) return { id, x: d.x, y: d.y, name: d.title };
    const p = frame.value?.Points[id];
    return p ? { id, x: p.X, y: p.Y, name: name(id) } : old?.id === id ? old : undefined;
  });
  // A truck moves with every reading. Follow it in steps of 200 m, so that rows do not jump about.
  const start = computed<(XY & { id: string }) | undefined>((old) => {
    const at = startSpot.value;
    return old && at && old.id === at.id && Math.hypot(old.x - at.x, old.y - at.y) < 20000 ? old : at;
  });
  const jobs = computed(() => frame.value ? listJobs(frame.value, { name, health: health.value, capacity: capacity.value || undefined, start: start.value }) : []);
  const shownJobs = computed(() => sortJobs(filterJobs(jobs.value, filter), sort.value));
  const activeFilters = computed(() => [filter.cargo, filter.trailer, filter.maxKm, !filter.readyOnly, filter.aiOnly, filter.easyOnly, capacity.value, startId.value].filter(Boolean).length);
  function clearFilters() {
    Object.assign(filter, emptyFilter());
    capacity.value = undefined;
    startId.value = "";
    if (sort.value === "near") sort.value = "hour";
  }
  function jobsNear(id: string, ai: boolean) {
    Object.assign(filter, { search: "", cargo: "", aiOnly: ai });
    startId.value = id;
    sort.value = "near";
  }
  const regionPay = (id: string) => {
    const p = frame.value?.Points[id], region = p && regionAt(p.X, p.Y);
    const bonus = region && towns.value.get(region.toLowerCase())?.payment_bonus;
    return bonus && Number.parseFloat(bonus) > 0 ? { region, bonus } : undefined;
  };

  const lifetime = new AbortController();
  const busy = new Set<string>();
  async function read<T>(path: string, seconds: number, use: (data: T) => void) {
    if (busy.has(path) || document.hidden || !connection.value.base || connection.value.trouble) return;
    busy.add(path);
    const send = request.value;
    try {
      const response = await send(path, { signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(seconds * 1000)]) });
      if (!response.ok) throw Error();
      const data = await response.json() as T;
      if (!lifetime.signal.aborted && send === request.value) use(data);
    } finally {
      busy.delete(path);
    }
  }
  const readMarket = () => can("official") ? read<Snapshot>("dedicated", 22, (data) => {
    if (data.State !== "ok" || !data.Orders || !data.Points) throw Error();
    failed.value = false;
    if (frame.value?.timestamp === data.timestamp) return;
    frame.value = withRecipes(data);
    frameAt.value = now.value = Date.now();
  }).catch(() => { failed.value = true; }) : undefined;
  const readDrivers = () => can("players") || can("companyFleet") ? read<DriverFrame>("drivers", 9, (data) => {
    if (!Array.isArray(data.drivers) || driverFrame.value?.observedAt === data.observedAt) return;
    for (const d of data.drivers as Driver[]) {
      const last = stoppedSince.get(d.id);
      if (!last || Math.hypot(last.x - d.x, last.y - d.y) > 3000) stoppedSince.set(d.id, { x: d.x, y: d.y, at: Date.now() });
    }
    driverFrame.value = data;
    driversAt.value = Date.now();
  }).catch(() => undefined) : undefined; // Positions expire by themselves.
  const readTowns = () => can("official") ? read<Town[]>("regions", 9, (data) => {
    if (Array.isArray(data)) towns.value = new Map(data.map((t) => [t.name.toLowerCase(), t]));
  }).catch(() => undefined) : undefined;
  const readAll = () => { void readMarket(); void readDrivers(); void readTowns(); };

  // Another server is another world. A server that comes back is the same one.
  let world = "";
  watch(connection, ({ serverId }) => {
    if (!serverId) return;
    if (world && world !== serverId) {
      frame.value = driverFrame.value = undefined;
      towns.value = new Map();
      stoppedSince.clear();
      clearFilters();
    }
    world = serverId;
  }, { immediate: true, flush: "sync" });
  watch(() => [connection.value.base, connection.value.serverId, connection.value.trouble, connection.value.status?.capabilities.official.available].join(), readAll);

  const timers: number[] = [];
  const wake = () => { if (!document.hidden) { now.value = Date.now(); readAll(); } };
  onMounted(() => {
    timers.push(window.setInterval(() => { now.value = Date.now(); }, 1000), window.setInterval(readMarket, 5000),
      window.setInterval(readDrivers, 2500), window.setInterval(readTowns, 60000));
    document.addEventListener("visibilitychange", wake);
    readAll();
  });
  onUnmounted(() => {
    lifetime.abort();
    timers.forEach(clearInterval);
    document.removeEventListener("visibilitychange", wake);
  });

  return { session, connection, request, can, frame, age, state, failed, names, name, health, sites, drivers, driversAt, driverFrame, towns, regionPay, jobs, shownJobs, filter, sort, capacity, startId, startSpot, activeFilters, clearFilters, jobsNear };
}
export type Store = ReturnType<typeof createStore>;
const key: InjectionKey<Store> = Symbol("Market store");
export function provideStore(session: Session) {
  const store = createStore(session);
  provide(key, store);
  return store;
}
export function useStore() {
  const store = inject(key);
  if (!store) throw Error("Market store missing");
  return store;
}
