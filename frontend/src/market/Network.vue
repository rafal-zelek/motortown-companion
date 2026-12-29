<script setup lang="ts">
import { computed, provide, nextTick, ref, shallowRef, onMounted, onUnmounted, watch } from "vue";
import {
  ArrowRight,
  Focus,
  Layers,
  Plus,
  Minus,
  Search,
  MapPin,
  X,
} from "@lucide/vue";
import { Camera, gestures } from "../map/camera";
import { renderer } from "../map/render";
import {regions, regionAt, type Town} from "./regions";
import { marketRequest, type MarketStatus, type Feature } from "./client";
import { requestKey } from "./session";
import StaticConnections from "./StaticConnections.vue";
import VehicleReport from "./VehicleReport.vue";
import DriverMarkers from "./DriverMarkers.vue";
import TelemetryHistory from "./TelemetryHistory.vue";
import type { Driver, DriverFrame } from "./drivers";
import ProfitFinder from "./ProfitFinder.vue";
import OrderBoard from "./OrderBoard.vue";
import Opportunities from "./Opportunities.vue";
import { opportunities } from "./opportunities";
import ChainAnnotations from "./ChainAnnotations.vue";
import PlanLines from "./PlanLines.vue";
import {supplyPlanner,type PlanFocus,type PlanLeg} from "./supplyPlan";
import SiteChain from "./SiteChain.vue";
import { aiLabel, network, orderFlowId, label, recipeItems, processReadings, type Snapshot, type Flow, type Node } from "./economy";
import "../map.css";
const panelTab = ref<"network"|"profit">("network");
const openedFinder=ref(false);
watch(panelTab, tab => { if(tab==="profit") openedFinder.value=true; else previewId.value=undefined; });
const previewId=ref<number>();
const previewStops=computed(()=>{
  if (panelTab.value!=="profit" || previewId.value===undefined) return;
  const frame=snapshot.value;
  const order=frame?.Orders.find(o=>o.ID===previewId.value && o.Qty>0);
  if (!frame || !order) return;
  const from=frame.Points[order.From], to=frame.Points[order.To];
  if (from && to) return [from,to].map(p=>({x:p.X,y:p.Y}));
});
function previewConnection(order:Snapshot["Orders"][number]) {
  previewId.value=order.ID;
  fit();
}
function locateFinderSite(id:string) {
  const site=nodes.value.get(id);
  if (!site) return;
  panelTab.value="network";
  select(site);
  pickup(site);
}
function locateFinderRoute(order:Snapshot["Orders"][number]) {
  if (!recipeRoutes.value.has(orderFlowId(order))) return;
  panelTab.value="network";
  inspectOrder(order);
  fit();
}
const props = defineProps<{base:string; serverId:string; status?:MarketStatus; note:string}>();
const lifetime = new AbortController();
const request = marketRequest(props.base, props.serverId, lifetime.signal);
provide(requestKey, request);
// Older servers lack /status. Their response payloads determine coverage.
const available = (feature:Feature) => !!props.base && !props.note && (props.status?.capabilities[feature].available ?? true);
const params = new URLSearchParams(location.search);
const dedicated = params.has("dedicated") || (!import.meta.env.DEV && !params.has("replay") && !params.has("live"));
const showRegions = ref(false);
const townStats = shallowRef(new Map<string,Town>());
const townStatus = ref("");
watch(() => showRegions.value && available("official"),(enabled,_,cleanup) => {
  if (!enabled) return;
  const controller = new AbortController();
  const refresh = async () => {
    try {
      const response = await request("regions",{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(9000)])});
      if (!response.ok) throw Error();
      const towns: Town[] = await response.json();
      if (controller.signal.aborted) return;
      townStats.value = new Map(towns.map(t => [t.name.toLowerCase(),t]));
      townStatus.value = towns.length ? "" : "No town readings";
    } catch {
      if (!controller.signal.aborted) { townStats.value = new Map(); townStatus.value = "Town readings unavailable"; }
    }
  };
  townStats.value = new Map();
  townStatus.value = "Loading town readings…";
  void refresh();
  const id = setInterval(refresh,15000);
  cleanup(()=>{ clearInterval(id); controller.abort(); });
});
const pointRegions = computed(() => {
  const regionsById = new Map<string,string>();
  if (showRegions.value) for (const [id,p] of Object.entries(snapshot.value?.Points ?? {})) {
    const name=regionAt(p.X,p.Y);
    if (name) regionsById.set(id,name);
  }
  return regionsById;
});
function regionalPay(id:string) {
  const name=pointRegions.value.get(id);
  const rate=name && townStats.value.get(name.toLowerCase())?.payment_bonus;
  return rate && Number.parseFloat(rate)>0 ? rate : undefined;
}
function routeRegionLabel(from:string,to:string) {
  if (!showRegions.value) return "";
  const pickup=regionalPay(from), drop=regionalPay(to);
  if (pickup && pointRegions.value.get(from)===pointRegions.value.get(to)) return "Region +"+pickup;
  return [pickup && "Pickup region +"+pickup,drop && "Drop-off region +"+drop].filter(Boolean).join(" / ");
}
const regionSummary = computed(() => {
  if (townStatus.value) return townStatus.value;
  const boosted=[...townStats.value.values()].filter(t=>Number.parseFloat(t.payment_bonus ?? "")>0);
  if (boosted.length) return boosted.length+" regions with a pay bonus";
  const complete=regions.every(r=>Number.parseFloat(townStats.value.get(r.name.toLowerCase())?.payment_bonus ?? "")===0);
  return complete ? "Regional pay bonus · 0% in all 7 regions" : "Regional pay readings incomplete";
});
function townRate(name:string|undefined) {
  if (!name) return "Outside mapped regions";
  const rate = townStats.value.get(name.toLowerCase())?.payment_bonus;
  return rate ? name+" · "+rate+" regional pay" : name+" · pay unavailable";
}
const replay = !dedicated && !params.has("live");
const savedAt = computed(() =>
  snapshot.value
    ? new Date(snapshot.value.timestamp).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "",
);
const rawSnapshot = shallowRef<Snapshot>();
const snapshot = computed(() => {
  const frame = rawSnapshot.value;
  if (!frame || !dedicated) return frame;
  const production = available("production") && (!frame.ProductionObservedAt || now.value / 1000 - frame.ProductionObservedAt <= 40);
  const shipping = available("shipping") && (!frame.Ledger || now.value / 1000 - frame.Ledger.observedAt <= 40);
  if (production && shipping) return frame;
  return {...frame, ProductionObservedAt: production ? frame.ProductionObservedAt : undefined,
    Points: production ? frame.Points : Object.fromEntries(Object.entries(frame.Points).map(([id,point]) => [id, {...point, Entity:undefined}])),
    Ledger: shipping ? frame.Ledger : undefined, Orders: shipping ? frame.Orders : frame.Orders.map(order => ({...order, CargoKey:undefined, companyAiLoaded:undefined, TariffPerKm:undefined, ClimbCm:undefined, Distance:0}))};
});
const
  now = ref(Date.now()),
  filter = ref(""),
  stockedOnly = ref(false),
  query = ref(""),
  center = ref(""),
  route = ref(""),
  inspectChain = ref(false),
  colocated = ref<string[]>([]),
  error = ref("");
const age = computed(() =>
  Math.max(
    0,
    Math.floor((now.value - (snapshot.value?.timestamp ?? 0)) / 1000),
  ),
);
const live = computed(
  () => !replay && (!dedicated || available("official")) && snapshot.value && age.value < 14 && !error.value,
);
const data = computed(() => snapshot.value && network(snapshot.value, !dedicated));
const planFocus=ref<PlanFocus>();
const selectedLegId=ref("");
const legId=(leg:PlanLeg)=>JSON.stringify([leg.from,leg.to,leg.key,leg.slot,!!leg.clearance]);
const selectedStep=computed(()=>planLegs.value.findIndex(l=>legId(l)===selectedLegId.value));
const planner=computed(()=>dedicated && live.value && snapshot.value?.ProductionObservedAt ? supplyPlanner(snapshot.value) : undefined);
const expandedPlan=computed(()=>planFocus.value && planner.value?.expand(planFocus.value));
const planLegs=computed(()=>expandedPlan.value?.legs ?? (inspectChain.value && center.value && !route.value
  ? planner.value?.direct(center.value,filter.value) ?? [] : []));
function openPlan(focus:PlanFocus) {
  pinRoutes([]);
  selectedDriver.value=undefined;
  selectedLegId.value="";
  planFocus.value=focus;
  void nextTick(()=>{fit();scroll.value?.scrollTo(0,0);});
}
function inspectLeg(leg:PlanLeg) {
  if (expandedPlan.value || compactRoutes.value) {
    pinRoutes([]);
    selectedLegId.value=legId(leg);
  }
  else openPlan({site:leg.to,slot:leg.slot,key:leg.key,from:leg.from});
}
const recipeRoutes = computed(() => new Set(data.value?.links.map(flow => flow.id)));
const nodes = computed(() => data.value?.nodes ?? new Map<string, Node>());
const ideas = computed(() => (data.value ? opportunities(data.value, dedicated) : []));
const cards = computed(() =>
  ideas.value.flatMap((c) => {
    const missing = c.missing.filter(
      (m) =>
        (!filter.value || m.key === filter.value) &&
        match(
          c.site.name,
          c.output,
          label(m.key),
          ...m.deliveries.map((l) => l.from.name),
          ...m.producers.map((s) => s.name),
        ),
    );
    return missing.length ? [{ ...c, missing }] : [];
  }),
);
const keys = computed(() =>
  [
    ...new Set([
      ...(data.value?.links.map((l) => l.key) ?? []),
      ...(data.value?.balances.map((r) => r.key) ?? []),
      ...[...nodes.value.values()].flatMap(({raw}) => [
        ...Object.keys(raw.In ?? {}), ...Object.keys(raw.Out ?? {}),
        ...(raw.Entity?.configs.flatMap(c => [...recipeItems(c.inputs,c.inputTypes), ...recipeItems(c.outputs,c.outputTypes)].map(i=>i.key)) ?? []),
      ]),
      filter.value,
    ]),
  ]
    .filter(Boolean)
    .sort((a, b) => label(a).localeCompare(label(b))),
);
const match = (...words: string[]) =>
  words.join(" ").toLowerCase().includes(query.value.trim().toLowerCase());
const filtered = computed(
  () =>
    data.value?.links.filter(
      (l) =>
        (!filter.value || l.key === filter.value) &&
        match(l.from.name, l.to.name, label(l.key)),
    ) ?? [],
);
const hubs = computed(() => {
  const score = new Map<string, number>();
  for (const l of filtered.value)
    for (const id of [l.from.hub, l.to.hub])
      score.set(id, (score.get(id) ?? 0) + l.n);
  if (dedicated) for (const site of nodes.value.values()) {
    if (!score.has(site.id) && match(site.name)) score.set(site.id, 0);
  }
  return [...score.keys()]
    .map((id) => ({ site: nodes.value.get(id)!, count: score.get(id)! }))
    .sort((a, b) => b.count - a.count);
});
const hub = computed(
  () => dedicated ? nodes.value.get(center.value) :
    (query.value ? undefined : nodes.value.get(center.value)) ||
    hubs.value.find((h) => h.site.name === "Daily Cheese Inc.")?.site ||
    hubs.value[0]?.site,
);
const links = computed(() => filtered.value.filter(l =>
  l.from.hub === hub.value?.id || l.to.hub === hub.value?.id ||
  l.from.id === hub.value?.id || l.to.id === hub.value?.id));
const sides = computed(() => [
  links.value.filter((l) => l.to.hub === hub.value?.id || l.to.id === hub.value?.id),
  links.value.filter((l) => l.from.hub === hub.value?.id || l.from.id === hub.value?.id),
]);
const balance = computed(
  () =>
    data.value?.balances.filter(
      (r) =>
        r.gap > 0 &&
        (!filter.value || filter.value === r.key) &&
        match(r.site.name, label(r.key)),
    ) ?? [],
);
const chosen = computed(() => data.value?.links.find((l) => l.id === route.value));
const activeSites = computed(() => new Set(filtered.value.flatMap(flow => [flow.from, flow.to])));
// A dedicated site exists independently of its current orders and stock gaps.
const mapSites = computed(() => {
  const visible = new Set(activeSites.value);
  for (const site of nodes.value.values()) {
    if (!match(site.name)) continue;
    if (filter.value && !(filter.value in (site.raw.In ?? {})) &&
        !(filter.value in (site.raw.Out ?? {})) && !site.raw.Entity?.configs.some(c =>
          [...recipeItems(c.inputs,c.inputTypes), ...recipeItems(c.outputs,c.outputTypes)].some(i=>i.key === filter.value))) continue;
    visible.add(site);
  }
  return [...visible];
});
const chainFlows = computed(() => chosen.value ? [chosen.value] : links.value);
const chainSites = computed(() => {
  if (!inspectChain.value || !hub.value) return [];
  if (chosen.value) return [chosen.value.from, chosen.value.to];
  return [...new Set([hub.value, ...chainFlows.value.flatMap(flow => [flow.from, flow.to])])];
});
const miniZoom = 5;
const detailZoom = 9;
const mapZoom = ref(0);
const annotatedSites = computed(() => mapZoom.value >= miniZoom ? mapSites.value : []);
const chainView = shallowRef<{matrix: DOMMatrix; bounds: {left: number; top: number; right: number; bottom: number}}>();
const cap = ref(80);
const mapSurface = ref<HTMLElement>();
const canvas = ref<HTMLCanvasElement>(),
  overlay = ref<HTMLCanvasElement>(),
  cam = new Camera(),
  scroll = ref<HTMLElement>();
let view: ReturnType<typeof renderer>,
  input: ReturnType<typeof gestures>,
  timer = 0,
  raf = 0,
  loading = false;

const hits: { x: number; y: number; n: Node }[] = [];
const labelHits: {x:number; y:number; w:number; h:number; site:Node}[] = [];
const inboundColor = "#087967", outboundColor = "#763ead";
const hoveredRoutes = ref<string[]>([]), pinnedRoutes = ref<string[]>([]), pinnedId = ref("");
const pinOptions = computed(() => (data.value?.links ?? []).filter(l => pinnedRoutes.value.includes(l.id)));
const pinned = computed(() => pinOptions.value.find(l=>l.id===pinnedId.value) ?? pinOptions.value[0]);
const inspectedOrderId = ref<number>();
const pinnedContracts = computed(() => {
  const flow = pinned.value;
  return flow ? (snapshot.value?.Orders ?? []).filter(o =>
    o.From===flow.from.id && o.To===flow.to.id && (o.CargoKey || o.Key)===flow.key && o.Qty>0) : [];
});
const selectedOrder = computed(() => pinnedContracts.value.find(o => o.ID === inspectedOrderId.value));
const activeRoutes = computed(() => hoveredRoutes.value.length ? hoveredRoutes.value : pinned.value ? [pinned.value.id] : []);
const routeChoices=computed(()=>{
  const choices=new Map<string,{name:string;flow?:Flow;leg?:PlanLeg}>();
  if (!inspectChain.value) return choices;
  if (!planFocus.value) for (const flow of chainFlows.value) {
    choices.set(flow.id,{name:label(flow.key)+" · "+flow.from.name+" → "+flow.to.name,flow});
  }
  for (const leg of planLegs.value) {
    const name=label(leg.key)+" · "+snapshot.value?.Points[leg.from]?.Name+" → "+snapshot.value?.Points[leg.to]?.Name;
    choices.set(legId(leg),{name:name+" · slot "+leg.slot,leg});
  }
  return choices;
});
const previewLine=computed(()=>{
  const matrix=chainView.value?.matrix;
  if (!matrix || !previewStops.value) return;
  const [a,b]=previewStops.value.map(point=>matrix.transformPoint(point));
  const dx=b.x-a.x,dy=b.y-a.y;
  return {a,b,path:`M${a.x} ${a.y} Q${(a.x+b.x)/2-.12*dy} ${(a.y+b.y)/2+.12*dx} ${b.x} ${b.y}`};
});
const compactRoutes=computed(()=>!!chainView.value && chainView.value.bounds.right<=740 && routeChoices.value.size>3);
const selectedChoice=computed(()=>pinned.value?.id ?? selectedLegId.value);
const selectedLeg=computed(()=>planLegs.value[selectedStep.value]);
function chooseRoute(id:string) {
  const choice=routeChoices.value.get(id);
  pinRoutes(choice?.flow ? [choice.flow.id] : []);
  if (choice?.leg) selectedLegId.value=legId(choice.leg);
}
function pinRoutes(ids:string[]) {
  selectedLegId.value="";
  if (ids.length) selectedDriver.value = undefined;
  historyOrder.value = undefined;
  inspectedOrderId.value = undefined;
  pinnedRoutes.value = ids;
  pinnedId.value = ids[0] ?? "";
  hoveredRoutes.value = [];
  draw();
}
watch([activeRoutes, stockedOnly], draw);
const sheet = ref<HTMLElement>(), collapsed = ref(false), sheetSize = ref(57);
let handleStart: {y:number; size:number} | undefined, handleMoved=false;
const mapBottom = () => mobile() ? sheet.value?.getBoundingClientRect().top ?? innerHeight * 0.43 : innerHeight;
function snapSheet(close:boolean) {
  collapsed.value=close;
  sheetSize.value=close ? 24 : 57;
  void nextTick(draw);
}
function startHandle(e:PointerEvent) {
  if (!e.isPrimary || e.button !== 0) return;
  handleStart={y:e.clientY,size:sheetSize.value};
  handleMoved=false;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function moveHandle(e:PointerEvent) {
  if (!handleStart || !e.isPrimary) return;
  const delta=e.clientY-handleStart.y;
  if (Math.abs(delta)>4) handleMoved=true;
  if (handleMoved) {
    sheetSize.value=Math.max(24,Math.min(57,handleStart.size-delta/innerHeight*100));
    void nextTick(draw);
  }
}
function endHandle(e:PointerEvent) {
  if (!handleStart || !e.isPrimary) return;
  if (handleMoved) snapSheet(e.type==="pointercancel" ? collapsed.value : e.clientY-handleStart.y>0);
  handleStart=undefined;
}
const routePaths = new Map<string, Path2D>();
function highlight(ids: string[], reveal = false) {
  if (ids.length === hoveredRoutes.value.length && ids.every((id,i)=>id === hoveredRoutes.value[i])) return;
  hoveredRoutes.value = ids;
  draw();
  if (reveal && ids.length && !pinned.value) void nextTick(() =>
    scroll.value?.querySelector(".contract.highlighted")?.scrollIntoView({block:"nearest"}));
}
function labelRoutesAt(x:number,y:number) {
  const ids:string[]=[];
  for (const text of document.querySelectorAll<SVGTextElement>(".cargo[data-route-group]")) {
    const rect=text.getBoundingClientRect();
    if (x>=rect.left && x<=rect.right && y>=rect.top && y<=rect.bottom)
      ids.push(...JSON.parse(text.dataset.routeGroup!));
  }
  return ids;
}
function routesAt(x:number,y:number) {
  if (x < 0 || y < 0 || !overlay.value) return [];
  const ctx=overlay.value.getContext("2d")!;
  ctx.save();
  ctx.resetTransform();
  ctx.lineWidth=13;
  const ids = [...routePaths].filter(([,path])=>ctx.isPointInStroke(path,x,y)).map(([id])=>id);
  ctx.restore();
  ids.push(...labelRoutesAt(x,y));
  return [...new Set(ids)].sort();
}
const mobile = () => innerWidth <= 740;
function fit() {
  if (!input) return;
  input.stop();
  const planSites = planFocus.value ? [...new Set([planFocus.value.site,...planLegs.value.flatMap(l=>[l.from,l.to])])].flatMap(id=>nodes.value.get(id) ?? []) : [];
  const directSites = planLegs.value.flatMap(l=>[l.from,l.to]).flatMap(id=>nodes.value.get(id) ?? []);
  const spots = previewStops.value ?? (planSites.length ? planSites : chosen.value
    ? [chosen.value.from, chosen.value.to]
    : chainSites.value.length ? [...chainSites.value,...directSites] : mapSites.value);
  if (!spots.length) {
    draw();
    return;
  }
  const cos=Math.cos(cam.angle), sin=Math.sin(cam.angle);
  const xs=spots.map(s=>cos*s.x-sin*s.y), ys=spots.map(s=>sin*s.x+cos*s.y);
  const l = mobile() ? 0 : 414,
    h = mapBottom(),
    w = innerWidth - l;
  const span = (v: number[]) =>
    Math.max(60000, Math.max(...v) - Math.min(...v));
  const mid = (v: number[]) => (Math.max(...v) + Math.min(...v)) / 2;
  cam.zoom = Math.min(
    6.6,
    Math.log2(
      (2200000 / 256) *
        Math.min(
          Math.max(100, w - 150) / span(xs),
          Math.max(85, h - 145) / span(ys),
        ),
    ),
  );
  const mx=mid(xs), my=mid(ys);
  cam.lock([cos*mx+sin*my,-sin*mx+cos*my], l + w / 2, h / 2 + 12);
  draw();
}
function drawNames(ctx: CanvasRenderingContext2D, selected: string) {
  const left = mobile() ? 0 : 416;
  const bottom = mapBottom();
  const city = cam.zoom >= miniZoom;
  const limit = city ? (mobile() ? 9 : 24) : (mobile() ? 4 : 9);
  const names = new Set<string>();
  const occupied: {x:number; y:number; w:number; h:number}[] = [];
  const visible = hits.filter(p => p.x >= left && p.y <= bottom);
  const priority = (n: Node) => n.id === selected ? 3 :
    n.raw.Entity?.statuses.some(s => s.progress > 0) ? 2 : n.raw.Entity?.configs.length ? 1 : 0;
  visible.sort((a,b) => priority(b.n) - priority(a.n) || a.n.id.localeCompare(b.n.id));
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.font = "600 11px system-ui";
  ctx.textBaseline = "middle";
  for (const {n, x, y} of visible) {
    if (names.size >= limit) break;
    if (names.has(n.name)) continue;
    const reading = city ? processReadings(n.raw.Entity)[0] : undefined;
    const product = reading ? (reading.product || "Slot "+reading.slot) : "";
    const caption = product.length > 23 ? product.slice(0,22)+"…" : product;
    const w = Math.max(Math.ceil(ctx.measureText(n.name).width)+10,
      reading ? Math.ceil(ctx.measureText(caption).width)+44 : 0);
    const h = reading ? 37 : 17;
    const gap = city ? 22 : 8;
    const positions = [[x-w/2,y-h-gap],[x-w/2,y+gap],[x+gap,y-h/2],[x-w-gap,y-h/2],
      [x+gap,y-h-gap],[x-w-gap,y-h-gap],[x+gap,y+gap],[x-w-gap,y+gap]];
    for (const [px,py] of positions) {
      const bx = Math.min(innerWidth-w-2, Math.max(left+2,px)), by = Math.min(bottom-h-2,Math.max(2,py));
      if (bx+w > innerWidth-56 && by < 154) continue;
      if (occupied.some(r => bx < r.x+r.w+5 && bx+w+5 > r.x && by < r.y+r.h+4 && by+h+4 > r.y)) continue;
      if (n.id !== selected && visible.some(pin => pin.x >= bx-2 && pin.x <= bx+w+2 && pin.y >= by-3 && pin.y <= by+h+2)) continue;
      occupied.push({x:bx,y:by,w,h});
      labelHits.push({x:bx,y:by,w,h,site:n});
      names.add(n.name);
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.lineTo(Math.max(bx,Math.min(x,bx+w)),Math.max(by,Math.min(y,by+h)));
      ctx.strokeStyle = n.id === selected ? "#55318b" : "#799a97";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(bx,by,w,h,5);
      ctx.fillStyle = n.id === selected ? "#55318b" : "#f7fbf9ed";
      ctx.fill();
      ctx.fillStyle = n.id === selected ? "#ffffff" : "#1b394b";
      ctx.fillText(n.name,bx+5,by+8.5);
      if (reading) {
        ctx.fillText(caption,bx+5,by+22);
        const pct = reading.percent;
        ctx.fillText(pct === undefined ? "—" : pct+"%",bx+w-32,by+22);
        ctx.fillStyle = "#b2c7c7";
        ctx.fillRect(bx+5,by+30,w-10,4);
        if (pct !== undefined) {
          ctx.fillStyle = n.id === selected ? "#64e8cf" : "#05796e";
          ctx.fillRect(bx+5,by+30,(w-10)*pct/100,4);
        }
      }
      break;
    }
  }
  ctx.restore();
}
const stockBySite = computed(() => new Map([...balance.value].reverse().map(r => [r.site,r])));
const important = (p:Node) => chosen.value?.from === p || chosen.value?.to === p ||
  (inspectChain.value && p.id === hub.value?.id);
const orderedSites = computed(() => [...mapSites.value].sort((a,b) => Number(important(b))-Number(important(a))));
function draw() {
  if (raf || lifetime.signal.aborted) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    view.paint(undefined, undefined, new Set<string>(), [], false);
    const el = overlay.value!,
      dpr = Math.min(devicePixelRatio, 2);
    const width = Math.round(innerWidth * dpr), height = Math.round(innerHeight * dpr);
    if (el.width !== width) el.width = width;
    if (el.height !== height) el.height = height;
    const ctx = el.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    const m = cam.matrix();
    const xy = (p:Node) => ({x:m.a*p.x+m.c*p.y+m.e, y:m.b*p.x+m.d*p.y+m.f});
    mapZoom.value = cam.zoom;
    const left=mobile() ? 0 : 416, bottom=mapBottom();
    chainView.value = {matrix: m, bounds: {left, top: 0, right: innerWidth, bottom}};
    hits.length = 0;
    labelHits.length = 0;
    routePaths.clear();
    const drawnFlows = inspectChain.value ? chainFlows.value : filtered.value;
    const heavy = drawnFlows.length > 150;
    function edge(l: Flow, picked = false) {
      const a = xy(l.from),
        b = xy(l.to),
        dx = b.x - a.x,
        dy = b.y - a.y;
      const cx=(a.x+b.x)/2-dy*0.12, cy=(a.y+b.y)/2+dx*0.12;
      // A quadratic Bézier lies in the convex hull of its endpoints and control point.
      if (Math.max(a.x,b.x,cx) < left-8 || Math.min(a.x,b.x,cx) > innerWidth+8 ||
          Math.max(a.y,b.y,cy) < -8 || Math.min(a.y,b.y,cy) > bottom+8) return;
      const color = inspectChain.value ?
        (l.to.id === center.value || l.to.hub === center.value ? inboundColor : outboundColor) : "#5442bb";
      const highlighted = activeRoutes.value.includes(l.id);
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.globalAlpha = activeRoutes.value.length ? (highlighted ? 1 : 0.13) : picked ? 1 : chosen.value ? 0.11 : heavy ? 0.085 : 0.8;
      if (stockedOnly.value && !(l.pickupStock && l.pickupStock > 0)) ctx.globalAlpha *= 0.25;
      ctx.lineWidth = highlighted ? 5 : picked ? 4 : heavy ? 1.15 : 2.2;
      const path = new Path2D();
      path.moveTo(a.x, a.y);
      path.quadraticCurveTo(cx,cy,b.x,b.y);
      ctx.stroke(path);
      routePaths.set(l.id,path);
      if ((picked || !heavy) && Math.hypot(dx, dy) > 34) {
        ctx.save();
        ctx.translate(a.x + dx * 0.5 - dy * 0.06, a.y + dy * 0.5 + dx * 0.06);
        ctx.rotate(Math.atan2(dy, dx));
        ctx.beginPath();
        ctx.moveTo(7, 0);
        ctx.lineTo(-5, -5);
        ctx.lineTo(-5, 5);
        ctx.fill();
        ctx.restore();
      }
    }
    if (!planFocus.value && (cam.zoom >= detailZoom || inspectChain.value)) {
      const ordered = stockedOnly.value ? [...drawnFlows].sort((a,b) => Number((a.pickupStock ?? 0) > 0) - Number((b.pickupStock ?? 0) > 0)) : drawnFlows;
      for (const l of ordered) if (!activeRoutes.value.includes(l.id)) edge(l);
      for (const l of drawnFlows) if (activeRoutes.value.includes(l.id)) edge(l);
      if (chosen.value) edge(chosen.value, true);
    }
    ctx.globalAlpha = 1;
    const stock = stockBySite.value;
    const pins = orderedSites.value;
    const processNodes = new Set(chainSites.value);
    for (const n of pins) {
      const { x, y } = xy(n);
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      hits.push({ x, y, n });
      if (cam.zoom >= miniZoom && cam.zoom < detailZoom) continue;
      const st = stock.get(n),
        color =
          important(n) ? "#5523c8" : st ? (st.output ? "#047761" : "#bf3152") : "#163b54";
      ctx.globalAlpha = processNodes.size && !processNodes.has(n) ? 0.24 : 1;
      ctx.fillStyle = color;
      ctx.strokeStyle = "white";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(
        x,
        y,
        important(n) ? 8 : pins.length > 100 ? 3.5 : 5,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.stroke();
    }
    if (cam.zoom < detailZoom) drawNames(ctx, inspectChain.value ? center.value : "");
  });
}
function clear() {
  planFocus.value=undefined;
  selectedLegId.value="";
  pinRoutes([]);
  route.value = "";
  cap.value = 80;
  scroll.value?.scrollTo(0, 0);
}
function select(n: Node) {
  selectedDriver.value = undefined;
  historyOrder.value = undefined;
  colocated.value = [...nodes.value.values()].filter(site => Math.hypot(n.x-site.x,n.y-site.y) < 1).map(site=>site.id);
  inspectChain.value = true;
  center.value = dedicated ? n.id : n.hub;
  navigatePanel("site");
  clear();
  draw();
}
function inspectOrder(order: Snapshot["Orders"][number]) {
  const source = nodes.value.get(order.From);
  if (!source || !recipeRoutes.value.has(orderFlowId(order))) return;
  select(source);
  const routeId = orderFlowId(order);
  route.value = routeId;
  pinRoutes([routeId]);
  inspectedOrderId.value = order.ID;
  void nextTick(() => scroll.value?.scrollTo(0, 0));
}
function deselect() {
  selectedDriver.value = undefined;
  historyOrder.value = undefined;
  center.value = "";
  colocated.value = [];
  inspectChain.value = false;
  clear();
  draw();
}
function show(l: Flow) {
  inspectChain.value = true;
  if (hub.value && ![l.to.hub, l.to.id, l.from.hub, l.from.id].includes(hub.value.id)) center.value = l.from.id;
  route.value = route.value === l.id ? "" : l.id;
  draw();
}
function navigatePanel(id: string) {
  void nextTick(() => {
    const section = document.getElementById("panel-" + id);
    if (section instanceof HTMLDetailsElement) section.open = true;
    section?.scrollIntoView({block: "start"});
  });
}
function zoomMap(delta: number) {
  const x = mobile() ? innerWidth / 2 : (innerWidth + 416) / 2;
  const y = mapBottom()/2;
  input.scale(delta, x, y);
}
function pickup(n: Node) {
  if (dedicated) {
    const x = mobile() ? innerWidth / 2 : (innerWidth + 416) / 2;
    cam.lock([n.x, n.y], x, mapBottom() / 2);
    draw();
    return;
  }
  location.assign("/?pickup=" + n.x + "," + n.y);
}
watch([filter, query], () => {
  clear();
  draw();
});
watch([snapshot,planFocus], draw);
async function poll() {
  now.value = Date.now();
  if (loading || (dedicated && !available("official"))) return;
  loading = true;
  try {
    const res = await (dedicated ? request : fetch)(
      replay
        ? "/market-snapshot.json"
        : dedicated ? "dedicated" : "/node_modules/.market/live.json?t=" + Date.now(),
      {
        cache: "no-store",
        signal: AbortSignal.timeout(dedicated ? 22000 : 3000),
      },
    );
    if (!res.ok) throw Error();
    const s: Snapshot = await res.json();
    if (s.State !== "ok" || !s.Orders || !s.PointCount) throw Error();
    const initial = !snapshot.value;
    if (snapshot.value?.timestamp !== s.timestamp) rawSnapshot.value = s;
    error.value = "";
    if (initial) {
      center.value = hub.value?.id ?? "";
      const requested = params.get("poi");
      const site = requested && nodes.value.get(requested);
      if (site) select(site);
      fit();
      if (location.hash === "#opportunities") navigatePanel("opportunities");
    }
  } catch {
    error.value = replay ? "Snapshot unavailable" : "Waiting for game";
  } finally {
    loading = false;
  }
}
const driverFrame = shallowRef<DriverFrame>();
const selectedDriver = shallowRef<Driver>();
const historyOrder = ref<number>();
const historyOpen = ref(false);
const historyKind = ref("overview");
const currentDrivers = computed(() => driverFrame.value && now.value / 1000 - driverFrame.value.observedAt <= 20 ? driverFrame.value.drivers.filter(d => available(d.kind === "player" ? "players" : "companyFleet")) : []);
const driver = computed(() => currentDrivers.value.find(d => d.id === selectedDriver.value?.id));
const historyOptions = computed(() => [
  ...(selectedDriver.value ? [{kind:"driver",id:selectedDriver.value.id,name:selectedDriver.value.name}] : []),
  ...(historyOrder.value !== undefined ? [{kind:"order",id:String(historyOrder.value),name:"Order #" + historyOrder.value}] : []),
  ...(pinned.value ? [{kind:"route",id:pinned.value.id,name:"Route · " + label(pinned.value.key)}] : []),
  ...(hub.value ? [{kind:"poi",id:hub.value.id,name:hub.value.name}] : []),
  {kind:"overview",id:"server",name:"Server"},
]);
const historyTarget = computed(() => historyOptions.value.find(t => t.kind === historyKind.value) ?? historyOptions.value[0]);
watch(() => historyOptions.value.map(t=>t.id).join("|"), () => { historyKind.value = historyOptions.value[0].kind; }, {flush:"sync"});
function inspectDriver(d:Driver) {
  selectedDriver.value = d;
  openHistory("driver");
}
function openHistory(kind:string) {
  historyKind.value = kind;
  historyOpen.value = true;
  void nextTick(() => scroll.value?.scrollTo(0,0));
}
function inspectHistory(id:number) {
  selectedDriver.value = undefined;
  historyOrder.value = id;
  openHistory("order");
}
let driverRequest: AbortController | undefined;
let driverTimer = 0;
async function pollDrivers() {
  if (driverRequest || (!available("players") && !available("companyFleet"))) return;
  const controller = new AbortController();
  driverRequest = controller;
  try {
    const res = await request("drivers", {cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(9000)])});
    if (res.ok) driverFrame.value = await res.json();
  } catch {
    // Drop old markers as their sample expires.
  } finally { driverRequest = undefined; }
}
onMounted(() => {
  view = renderer(canvas.value!, cam, draw);
  input = gestures(
    mapSurface.value!,
    cam,
    draw,
    () => highlight([]),
    () => false,
    (x, y) => {
      const target = document.elementFromPoint(x,y);
      const driverId = target?.closest("[data-driver]")?.getAttribute("data-driver");
      const tappedDriver = currentDrivers.value.find(d => d.id === driverId);
      if (tappedDriver) return () => inspectDriver(tappedDriver);
      const step = target?.closest("[data-plan-step]")?.getAttribute("data-plan-step");
      const tappedLeg = step != null ? planLegs.value[Number(step)] : undefined;
      if (tappedLeg) return () => inspectLeg(tappedLeg);
      const marker = Array.from(document.querySelectorAll<SVGCircleElement>(".marker-target")).reverse()
        .map(el => {const r=el.getBoundingClientRect();return {el,dist:Math.hypot(x-r.x-r.width/2,y-r.y-r.height/2)};})
        .filter(m=>m.dist<=20).sort((a,b)=>a.dist-b.dist)[0];
      const markerId=marker?.el.parentElement?.getAttribute("data-site-id");
      const markerSite=markerId && nodes.value.get(markerId);
      const cards = document.querySelectorAll<SVGGElement>(".site-stock[data-site-id]");
      const card = Array.from(cards).reverse().find(el => {
        const rect = el.getBoundingClientRect();
        return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
      });
      const cardSite = card?.dataset.siteId && nodes.value.get(card.dataset.siteId);
      const labelHit = labelHits.find(r => x >= r.x && x <= r.x+r.w && y >= r.y && y <= r.y+r.h);
      const hit = hits
        .filter((p) => Math.hypot(p.x - x, p.y - y) < 17)
        .sort(
          (a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y),
        )[0];
      return () => {
        if (markerSite) select(markerSite);
        else if (cardSite) select(cardSite);
        else if (hit && Math.hypot(hit.x-x,hit.y-y) <= 8) select(hit.n);
        else if (labelRoutesAt(x,y).length) pinRoutes(labelRoutesAt(x,y));
        else if (labelHit) select(labelHit.site);
        else if (hit) select(hit.n);
        else if (routesAt(x,y).length) pinRoutes(routesAt(x,y));
        else deselect();
      };
    },
    (x,y) => highlight(routesAt(x,y),true),
    -2, // Fitting the full island on a phone can start below zoom 1.
    true,
  );
  window.addEventListener("resize", fit);
  if (dedicated) { void pollDrivers(); driverTimer = window.setInterval(pollDrivers, 2500); }
  void view.load().catch(() => { if (!lifetime.signal.aborted) error.value = "Could not load Jeju roads"; });
  void poll();
  if (!replay) timer = window.setInterval(poll, 2500);
});
onUnmounted(() => {
  lifetime.abort();
  clearInterval(timer);
  clearInterval(driverTimer);
  driverRequest?.abort();
  cancelAnimationFrame(raf);
  window.removeEventListener("resize", fit);
  view.destroy();
  input.stop();
});
</script>
<template>
  <div ref="mapSurface" class="map-surface">
  <canvas id="map" ref="canvas" aria-label="Jeju supply map" title="Twist two fingers or use Shift + scroll to rotate" />
  <svg v-if="showRegions && chainView" class="region-layer" aria-label="Regional development">
    <g :transform="chainView.matrix.toString()">
      <polygon v-for="(r,i) in regions" :key="r.name" :points="r.points"
        :fill="['#157d76','#ae7635','#7f5696','#4564aa','#7b8036','#ae5b71','#398283'][i]"
        fill-opacity=".19" stroke="#525762" stroke-opacity=".65" vector-effect="non-scaling-stroke"/>
    </g>
    <g v-for="r in regions" :key="r.name" :transform="'translate('+chainView.matrix.transformPoint(r.center).x+' '+chainView.matrix.transformPoint(r.center).y+')'">
      <text>{{ r.name }}</text>
      <text v-if="townStats.has(r.name.toLowerCase())" y="13" class="region-rate">Pop {{ townStats.get(r.name.toLowerCase())?.population_bonus ?? '—' }} · Prod {{ townStats.get(r.name.toLowerCase())?.production_bonus ?? '—' }}</text>
      <text v-if="townStats.has(r.name.toLowerCase())" y="25" class="region-rate">Pay {{ townStats.get(r.name.toLowerCase())?.payment_bonus ?? '—' }}</text>
    </g>
  </svg>
  <canvas
    ref="overlay"
    class="overlay"
  />
  <ChainAnnotations :compact="compactRoutes" :region-label="routeRegionLabel" v-if="chainView" :show-base="dedicated" :stocked-only="stockedOnly" :mini="mapZoom < detailZoom" :selected="center" :active="compactRoutes ? (pinned ? [pinned.id] : []) : activeRoutes" :inbound-color="inboundColor" :outbound-color="outboundColor" :sites="annotatedSites" :flows="inspectChain && center && !planFocus ? chainFlows : []" v-bind="chainView" @select="select" />
  <PlanLines :compact="compactRoutes" :selected-step="selectedStep" :flow-selected="!!pinned" :region-label="routeRegionLabel" v-if="chainView && snapshot && planLegs.length" v-bind="chainView" :expanded="!!planFocus" :frame="snapshot" :legs="planLegs" @inspect="inspectLeg"/>
  <DriverMarkers v-if="dedicated && chainView" v-bind="chainView" :drivers="currentDrivers" :selected="selectedDriver?.id ?? ''" @select="inspectDriver"/>
  <svg v-if="previewLine" class="finder-preview" aria-label="Selected contract connection">
    <defs><marker id="finder-arrow" markerUnits="userSpaceOnUse" markerWidth="16" markerHeight="14" refX="10" refY="7" orient="auto"><path d="M1 1L14 7L1 13Z" fill="#075e74" stroke="white"/></marker></defs>
    <path :d="previewLine.path" fill="none" stroke="white" stroke-width="8"/>
    <path :d="previewLine.path" fill="none" stroke="#075e74" stroke-width="4" marker-end="url(#finder-arrow)"/>
    <circle :cx="previewLine.a.x" :cy="previewLine.a.y" r="5" fill="#075e74" stroke="white" stroke-width="2"/>
  </svg>
  </div>
  <aside class="route-legend" aria-label="Map route legend">
    <span v-if="showRegions">{{ regionSummary }}</span>
    <template v-if="inspectChain">
      <span><i :style="{color:inboundColor}"/>Inbound to POI</span>
      <span><i :style="{color:outboundColor}"/>Outbound from POI</span>
    </template>
    <span v-else><i style="color:#5442bb"/>Delivery route</span>
    <span v-if="dedicated && inspectChain">AI road ✓ = two-way road access · blocked = restricted approach</span>
    <span v-if="planLegs.some(leg => leg.order)"><i style="color:#08765d"/>Ready for pickup</span>
    <span v-if="planLegs.some(leg => !leg.order)"><i class="waiting"/>Allowed · awaiting pickup</span>
  </aside>
  <div class="tools">
    <button v-if="dedicated && available('official')" aria-label="Regional development" title="Regional development" :aria-pressed="showRegions" @click="showRegions=!showRegions"><Layers/></button>
    <button
      aria-label="Fit network"
      @click="
        route = '';
        if (!planFocus) inspectChain = false;
        fit();
      "
    >
      <Focus /></button
    ><button aria-label="Zoom in" @click="zoomMap(1)"><Plus /></button
    ><button aria-label="Zoom out" @click="zoomMap(-1)"><Minus /></button>
  </div>
  <div ref="sheet" class="sheet" :class="{collapsed}" :style="{'--sheet-height':sheetSize+'dvh'}">
    <button class="sheet-handle" :aria-label="collapsed ? 'Expand panel' : 'Collapse panel'" :aria-expanded="!collapsed"
      @pointerdown="startHandle" @pointermove="moveHandle" @pointerup="endHandle" @pointercancel="endHandle"
      @click="(!$event.detail || !handleMoved) && snapSheet(!collapsed)" @keydown.up.prevent="snapSheet(false)" @keydown.down.prevent="snapSheet(true)"><span/></button>
    <div class="head">
      <strong>Supply network</strong
      ><span :class="{ live }">{{
        replay
          ? snapshot
            ? "Saved · " + savedAt
            : error || "Loading…"
          : live
            ? "● Live · " + age + "s"
            : snapshot
              ? "Stale · " + age + "s"
              : note || (status && !available("official") ? "Official feed unavailable" : "Waiting for game")
      }}</span>
    </div>
    <div class="market-links">
      <a :href="params.has('phone') ? '/?phone' : '/'">GPS map</a>
      <span v-if="status">{{status.serverId}} · protocol {{status.protocolVersion}}</span>
      <span v-if="status?.observedAt">Observed {{new Date(status.observedAt * 1000).toLocaleTimeString()}}</span>
    </div>
    <div v-if="dedicated" class="sheet-tabs" role="navigation" aria-label="Supply views">
      <button :aria-pressed="panelTab==='network'" @click="panelTab='network'">Supply network</button>
      <button :aria-pressed="panelTab==='profit'" @click="panelTab='profit'; if (collapsed) snapSheet(false)">Profit Finder</button>
    </div>
    <section v-if="panelTab==='network' && selectedDriver" class="driver-info" aria-label="Driver details">
      <button class="unpin" aria-label="Close driver details" @click="selectedDriver=undefined"><X :size="15"/></button>
      <strong>{{ selectedDriver.kind==='ai' ? 'Company AI' : 'Player' }} · {{ driver?.name || selectedDriver.name }}</strong>
      <template v-if="driver">
        <div>{{ driver.vehicle || (driver.kind==='player' ? 'On foot' : 'Vehicle unreported') }}<template v-if="driver.speedKmh !== undefined"> · {{ Math.round(driver.speedKmh) }} km/h</template></div>
        <div>{{ driver.cargo?.length ? driver.cargo.map(c=>label(c.key) + ' × ' + c.qty).join(', ') : driver.cargo ? 'No cargo' : 'Cargo unreported' }}</div>
        <VehicleReport v-if="driver.days?.length" :key="driver.id" :days="driver.days"/>
      </template>
      <div v-else>No current position</div>
    </section>
    <section v-else-if="panelTab==='network' && pinned" class="route-details" aria-label="Connection details"
      :style="{'--route-color':pinned.to.id===center || pinned.to.hub===center ? inboundColor : outboundColor}">
      <button class="unpin" aria-label="Close connection details" @click="pinRoutes([])"><X :size="15" /></button>
      <strong>{{ pinned.from.name }} → {{ pinned.to.name }}</strong>
      <div v-if="showRegions">Pickup {{ townRate(regionAt(pinned.from.x,pinned.from.y)) }} → Drop-off {{ townRate(regionAt(pinned.to.x,pinned.to.y)) }}</div>
      <div v-if="dedicated">{{ aiLabel(pinned.from.id,pinned.to.id,pinned.key,pinned.companyAiLoaded) }}</div>
      <div>{{ label(pinned.key) }} · {{ pinned.qty }} cargo available · {{ pinned.n }} {{ pinned.n===1 ? "contract" : "contracts" }}</div>
      <button v-if="dedicated && available('history')" class="history-link" @click="openHistory('route')">Route history</button>
      <label v-if="pinOptions.length>1">Connections here
        <select aria-label="Connections here" :value="pinned.id" @change="pinnedId=($event.target as HTMLSelectElement).value; highlight([])">
          <option v-for="l in pinOptions" :key="l.id" :value="l.id">{{ l.from.name }} → {{ l.to.name }} · {{ label(l.key) }}</option>
        </select>
      </label>
      <details v-if="pinnedContracts.length" :key="pinned.id" :open="inspectedOrderId !== undefined" class="contract-list">
        <summary>Contract records · {{ pinnedContracts.length }}</summary>
        <div v-for="o in pinnedContracts" :key="o.ID" :class="{inspected:o.ID===inspectedOrderId}">
          #{{ o.ID }} · {{ o.Contract ? o.Contract.available + " / " + o.Contract.total + " available" : o.Qty + " available" }}
          <template v-if="o.Contract?.basePayment !== undefined"> · Base {{ o.Contract.basePayment.toLocaleString() }} cr</template>
          <template v-if="o.CargoKey"> · {{ label(o.CargoKey) }}</template>
          <template v-if="o.Distance > 0"> · {{ (o.Distance/100000).toFixed(1) }} km</template>
        </div>
      </details>
    </section>
    <div v-else class="collapsed-context">{{ hub?.name ?? "All sites" }}</div>
    <div v-show="panelTab==='network'" class="controls">
      <div>
        <Search :size="16" /><input
          v-model="query"
          type="search"
          placeholder="Find a site or cargo"
          aria-label="Search network"
        />
      </div>
      <select v-model="filter" aria-label="Cargo">
        <option value="">All cargo</option>
        <option
          v-for="k in keys"
          :key="k"
          :value="k"
        >
          {{ label(k) }}
        </option>
      </select>
      <select
        :value="hub?.id ?? ''"
        aria-label="Hub"
        @change="($event.target as HTMLSelectElement).value ? select(nodes.get(($event.target as HTMLSelectElement).value)!) : deselect()"
      >
        <option v-if="dedicated" value="">All sites</option>
        <option v-for="h in hubs" :key="h.site.id" :value="h.site.id">
          {{ h.site.name }} ({{ h.count }})
        </option>
      </select>
    </div>
    <div v-if="dedicated" v-show="panelTab==='profit'" class="scroll">
      <ProfitFinder v-if="openedFinder" :frame="snapshot" :live="!!live" :preview-id="previewLine ? previewId : undefined" @preview="previewConnection" :recipe-routes="recipeRoutes" @locate="locateFinderSite" @route="locateFinderRoute"/>
    </div>
    <div v-show="panelTab==='network'" ref="scroll" class="scroll">
      <div v-if="compactRoutes && routeChoices.size" class="route-picker">
        <select aria-label="Inspect map connection" :value="selectedChoice" @change="chooseRoute(($event.target as HTMLSelectElement).value)">
          <option value="">Inspect a connection ({{ routeChoices.size }})</option>
          <option v-for="[id,choice] in routeChoices" :key="id" :value="id">{{ choice.name }}</option>
        </select>
        <small v-if="selectedLeg">{{ selectedLeg.reason }} · {{ selectedLeg.qty }} × {{ label(selectedLeg.key) }} · {{ aiLabel(selectedLeg.from,selectedLeg.to,selectedLeg.order?.CargoKey || selectedLeg.key,selectedLeg.order?.companyAiLoaded) }}<template v-if="selectedLeg.order?.Contract?.basePayment != null"> · {{ selectedLeg.order.Contract.basePayment.toLocaleString() }} cr base</template></small>
        <button v-if="!planFocus && selectedLeg" @click="openPlan({site:selectedLeg.to,slot:selectedLeg.slot,key:selectedLeg.key,from:selectedLeg.from})">Open supply chain →</button>
      </div>
      <section v-if="planFocus && snapshot" class="plan-panel" aria-label="Supply chain plan">
        <button class="unpin" aria-label="Close supply chain plan" @click="planFocus=undefined"><X :size="15"/></button>
        <strong>{{ snapshot.Points[planFocus.site]?.Name }} · slot {{ planFocus.slot }}</strong>
        <ol><li v-for="(l,i) in planLegs" :key="[l.from,l.to,l.key,i].join('/')" :class="{waiting:!l.order,focused:i===selectedStep}">
          <b>{{ l.reason }} · {{ l.qty }} × {{ label(l.key) }}</b>
          <div>{{ snapshot.Points[l.from]?.Name }} → {{ snapshot.Points[l.to]?.Name }}</div>
          <small v-if="l.order">#{{ l.order.ID }} · {{ Math.min(l.order.Qty,snapshot.Points[l.from]?.Out?.[l.order.CargoKey || l.key] ?? 0) }} at pickup<template v-if="l.order.Contract?.basePayment !== undefined"> · {{ l.order.Contract.basePayment.toLocaleString() }} cr base</template></small>
        </li></ol>
        <small v-for="note in expandedPlan?.notes" :key="note">{{ note }}</small>
        <small v-if="!planLegs.length">{{ planner ? 'No confirmed shipment needed or available.' : 'Waiting for fresh recipe telemetry.' }}</small>
      </section>
      <div v-if="dedicated && base" class="telemetry-panel">
        <small v-if="!driverFrame || now / 1000 - driverFrame.observedAt > 20">Driver telemetry unavailable</small>
        <small v-else>{{ currentDrivers.filter(d=>d.kind==='player').length }} players · {{ driverFrame.coverage==='players' || !available('companyFleet') ? 'Company AI unavailable' : currentDrivers.filter(d=>d.kind==='ai').length + ' company AI' }}</small>
        <details v-if="available('history')" :open="historyOpen" @toggle="historyOpen = ($event.currentTarget as HTMLDetailsElement).open">
          <summary>Telemetry history</summary>
          <select v-if="historyOptions.length>1" v-model="historyKind" aria-label="History entity"><option v-for="t in historyOptions" :key="t.kind" :value="t.kind">{{ t.name }}</option></select>
          <TelemetryHistory v-if="historyOpen" :kind="historyTarget.kind" :id="historyTarget.id"/>
        </details>
      </div>
      <StaticConnections v-if="dedicated"/>
      <div v-if="!snapshot && (!dedicated || !note)" class="hint">
        {{ error || "Loading snapshot…" }}.
        <a href="/?market&demo">Open simulation</a>
      </div>
      <template v-if="snapshot">
        <div v-if="!replay && !live" class="warn">
          Last snapshot only · live feed unavailable
        </div>
        <div v-if="chosen" class="chosen">
          <button aria-label="Clear selection" @click="show(chosen)">
            <X :size="16" /></button
          ><strong v-if="selectedOrder && pinned?.id === chosen.id">#{{ selectedOrder.ID }} · {{ selectedOrder.Qty }} × {{ label(chosen.key) }}</strong>
          <strong v-else>{{ chosen.qty }} × {{ label(chosen.key) }}</strong>
          <p>{{ chosen.from.name }} → {{ chosen.to.name }}</p>
          <div class="actions">
            <button @click="pickup(chosen.from)">
              <MapPin :size="14" />{{ dedicated ? "Locate pickup" : "Pickup" }}</button
            ><button @click="select(chosen.to)">Next hub →</button>
          </div>
        </div>
        <OrderBoard v-if="dedicated" :history-available="available('history')" :preview-id="previewLine ? previewId : undefined" @preview="previewConnection" :recipe-routes="recipeRoutes" v-model:stocked-only="stockedOnly" :frame="snapshot" :site="center" :cargo="filter" :search="query" :now="now" @inspect="inspectOrder" @history="inspectHistory" />
        <section id="panel-site" aria-label="Site and supply chain">
          <div v-if="hub && hubs.length">
            <button v-if="dedicated && available('history')" class="history-link" @click="openHistory('poi')">Site history</button>
            <label v-if="colocated.length > 1" class="location-picker">Sites at this location
              <select aria-label="Sites at this location" :value="hub.id" @change="select(nodes.get(($event.target as HTMLSelectElement).value)!)">
                <option v-for="id in colocated" :key="id" :value="id">{{ nodes.get(id)?.name }} · {{ id.slice(-6) }}</option>
              </select>
            </label>
            <p class="route-hint">Solid routes have orders and pickup stock. {{ compactRoutes ? 'Tap a line or pick a connection above to see its details.' : 'Click a dashed red dependency to plan the chain.' }}</p>
            <SiteChain @plan="openPlan" :frame="dedicated && live ? snapshot : undefined" @pin="pinRoutes" :history-available="available('history')" :site="hub" :active="activeRoutes" :style="{'--inbound':inboundColor,'--outbound':outboundColor}" @highlight="highlight" :sides="sides" :cargo="filter" :observed-at="snapshot.ProductionObservedAt" @select="select" />
          </div>
          <p v-else-if="dedicated && hubs.length" class="hint">Select a site to inspect its supply chain. Click or tap a route for details.</p>
          <p v-else>No matching hubs</p>
        </section>
        <details id="panel-opportunities">
          <summary>Ingredient shortages · {{ cards.length }}</summary>
          <Opportunities :telemetry-missing="dedicated && !snapshot?.ProductionObservedAt" :cards="cards" :selected="chosen" @show="show" @pickup="pickup" @chain="select" />
        </details>
        <p class="hint">
          {{ replay ? "Saved snapshot" : dedicated ? "Dedicated server Web API" : "Client snapshot" }} ·
          {{ snapshot.PointCount }} sites · {{ snapshot.OrderCount }} records ·
          {{ data?.ignored }} excluded from the map.
          <a href="/?market&demo">Compare simulation</a>
        </p>
      </template>
    </div>
  </div>
</template>
<style scoped>
.finder-preview{position:fixed;inset:0;width:100%;height:100dvh;pointer-events:none}
.sheet-tabs{display:flex;gap:4px;margin:4px 0;flex:none}.sheet-tabs button{border:0;border-bottom:2px solid transparent;background:none;padding:6px 8px;font:600 13px system-ui;color:#536978;cursor:pointer}.sheet-tabs button[aria-pressed=true]{border-color:#087568;color:#075c53}

.market-links{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;padding:4px 8px;font-size:12px}.route-picker{display:grid;gap:4px;margin:6px 0}.route-picker select,.route-picker button{max-width:100%;min-width:0;padding:7px;font:inherit}.plan-panel{padding:9px 0;font-size:13px}.plan-panel ol{padding-left:23px;margin:6px 0}.plan-panel li{padding:4px;color:#0c6957}.plan-panel li.waiting{color:#993332}.plan-panel li.focused{background:#e2eef0}.plan-panel small{display:block}
.history-link{cursor:pointer;border:0;background:none;color:#075d6a;text-decoration:underline;font:inherit;padding:4px 0}
.driver-info,.telemetry-panel{font-size:13px;padding:7px 8px}.driver-info{background:#edf4fa;border-left:4px solid #194c98}.telemetry-panel small{color:#496477}.telemetry-panel summary{cursor:pointer;font-weight:650;margin:5px 0}.telemetry-panel select{max-width:100%}
.sheet-handle,.collapsed-context{display:none}.route-hint{color:#496477;font-size:12px}.route-details{flex:none;padding:7px 8px;border-left:4px solid var(--route-color);background:#f1f5f6;font-size:12px;line-height:1.35}.route-details strong{display:block}.route-details select{max-width:100%;font-size:12px}.contract-list{max-height:90px;overflow:auto}.contract-list .inspected{background:#dcefeb;font-weight:650}.contract-list summary{cursor:pointer}.unpin{float:right;padding:3px;background:none;border:0;cursor:pointer}
.route-legend {
  position: fixed;
  top: max(14px, env(safe-area-inset-top));
  left: 440px;
  max-width: calc(100vw - 520px);
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  padding: 6px 9px;
  border-radius: 9px;
  background: #fffffff2;
  color: #233848;
  box-shadow: 0 1px 5px #102f5133;
  font: 600 11px/1.35 system-ui;
  pointer-events: none;
}
.route-legend span { display: inline-flex; gap: 5px; align-items: center; }
.route-legend i { position: relative; width: 18px; border-top: 2px solid; }
.route-legend i::after {
  content: ""; position: absolute; top: -4px; right: -1px;
  border-block: 3px solid transparent; border-left: 5px solid currentColor;
}
.route-legend .waiting { color: #ae3d3c; border-top-style: dashed; }
@media (max-width:740px) {
  .route-legend { left: max(10px, env(safe-area-inset-left)); max-width: calc(100vw - 88px); }
}
.region-layer {position:fixed;inset:0;width:100%;height:100%;pointer-events:none}
.region-layer text {text-anchor:middle;font:700 13px system-ui;fill:#25344a;stroke:#fff;stroke-width:3px;paint-order:stroke}
.region-layer .region-rate {font-size:10px}
.tools button[aria-pressed=true] {background:#146b63;color:white}
.map-surface {position:fixed;inset:0;touch-action:none}
.tools {touch-action:none}
@media (pointer:coarse) {.tools button {min-width:44px;min-height:44px}}
.overlay {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100dvh;
  pointer-events: none;
}
.sheet,
.tools button {
  background: white;
  box-shadow: 0 6px 24px #102f5129;
}
.sheet {
  -webkit-touch-callout: default;
  -webkit-user-select: text;
  user-select: text;
  position: fixed;
  inset: 14px auto 14px 14px;
  width: 384px;
  border-radius: 22px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 14px 14px 0;
}
.tools {
  position: fixed;
  right: 14px;
  top: 14px;
  display: grid;
  gap: 8px;
}
.tools button,
.head a,
.next {
  width: 38px;
  height: 38px;
  padding: 0;
  display: grid;
  place-items: center;
  color: inherit;
}
.head,
.panel-nav,
.panel-nav button,
.controls,
.controls div,
.row,
.branch,
.recipe,
.actions,
.actions button {
  display: flex;
  align-items: center;
  gap: 6px;
}
.head strong {
  font-size: 19px;
  letter-spacing: -0.7px;
}
.head span {
  margin-left: auto;
  background: #ffe8ce;
  color: #803211;
  padding: 6px 10px;
  border-radius: 16px;
  font-size: 12px;
  font-weight: 700;
}
.head .live {
  background: #d6faea;
  color: #006e52;
}
.panel-nav {
  background: #eef3f8;
  border-radius: 14px;
  padding: 4px;
  margin: 9px 0;
}
.panel-nav button {
  background: transparent;
  flex: 1 0 auto;
  padding: 9px 4px;
  justify-content: center;
  font-size: 12px;
  border-radius: 11px;
}
.panel-nav button:hover, .panel-nav button:focus-visible {
  background: #35daf8;
}
.controls {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.controls > div {
  grid-column: 1 / -1;
}
.controls div,
select {
  background: white;
  border: 1px solid #d5dee6;
  border-radius: 12px;
  padding: 0 9px;
  height: 38px;
  min-width: 0;
  flex: 1;
}
input,
select {
  background: transparent;
  font-size: 13px;
  font-weight: 600;
  min-width: 0;
  width: 100%;
}
input {
  border: 0;
}
.scroll > details {
  border-top: 1px solid #d5dee6;
  margin-top: 12px;
}
.scroll > details > summary {
  cursor: pointer;
  font-weight: 650;
  padding: 10px 0;
}
.scroll {
  overflow: auto;
  overscroll-behavior: contain;
  margin-top: 12px;
  padding-bottom: 15px;
}
.summary,
.chosen {
  background: #182941;
  color: white;
  border-radius: 14px;
  padding: 12px 14px;
}
.summary b,
.summary span,
.row small,
.factory strong {
  display: block;
}
.summary span {
  color: #92e9fe;
  font-size: 12px;
  margin-top: 4px;
}
.chosen {
  background: #5436b6;
  margin-bottom: 8px;
  font-size: 14px;
}
.chosen > button {
  float: right;
  padding: 4px;
  background: transparent;
}
.actions button {
  background: white;
  color: #192342;
  padding: 8px 14px;
  font-size: 13px;
}
h3 {
  margin: 14px 0 7px;
  font-size: 13px;
}
small,
.hint {
  color: #54687d;
  font-size: 12px;
  line-height: 1.45;
}
.row {
  flex: 1;
  width: 100%;
  text-align: left;
  justify-content: space-between;
  font-size: 14px;
  padding: 9px 8px;
  border-radius: 11px;
  border-bottom: 1px solid #eff2f5;
}
.row[aria-pressed="true"],
.row:hover,
.next:hover {
  background: #e5f8ff;
}
.row small {
  font-weight: 500;
  margin-top: 3px;
}
.row b {
  white-space: nowrap;
  text-align: right;
  font-size: 13px;
}
.next {
  background: #f1f5fa;
  border-radius: 12px;
}
.rail {
  margin-left: 6px;
  padding-left: 13px;
  border-left: 2px solid #18a39e;
}
.out {
  border-color: #8967df;
}
.branch {
  position: relative;
}
.branch:before {
  content: "";
  position: absolute;
  left: -14px;
  width: 12px;
  border-top: 2px solid #18a39e;
}
.out .branch:before {
  border-color: #8967df;
}
.factory {
  background: #f2effe;
  color: #5033a6;
  border-radius: 14px;
  padding: 12px;
  margin-top: 10px;
  font-size: 13px;
}
.inventory-row {
  -webkit-user-select: text;
  user-select: text;
  -webkit-touch-callout: default;
  display: block;
  width: 100%;
  text-align: left;
  background: transparent;
  padding: 6px 8px;
  border-radius: 6px;
}
.inventory-row[aria-pressed="true"] {
  background: #5033a6;
  color: white;
}
.inventory-row:focus-visible {
  outline: 2px solid #5033a6;
}
.slot { margin-top: 8px; }
.location-picker { display: block; margin-bottom: 8px; }
.recipe {
  flex-wrap: wrap;
  margin-top: 8px;
}
.recipe button {
  font-size: 12px;
  background: white;
  padding: 6px;
  border-radius: 7px;
}
.green {
  color: #047761;
}
.red,
.warn {
  color: #b62946;
}
.warn {
  padding: 10px;
  font-weight: 700;
}
@media (max-width: 740px) {
  .sheet {
    inset: auto 0 0;
    width: 100%;
    height: var(--sheet-height,57dvh);
    padding: 5px 12px 0;
    border-radius: 20px 20px 0 0;
  }
  .route-details{max-height:calc(var(--sheet-height) - 74px);overflow:auto}.sheet-handle{display:grid;place-items:center;min-height:25px;flex:none;width:100%;background:none;border:0;touch-action:none;cursor:ns-resize}
  .sheet-handle span{width:44px;height:5px;border-radius:4px;background:#8399a2}
  .sheet.collapsed .controls,.sheet.collapsed .scroll{display:none}
  .sheet.collapsed .collapsed-context{display:block;padding:8px 0;font-weight:600}
  .panel-nav {
    margin: 3px 0 7px;
  }
  .head strong {
    font-size: 17px;
  }
  .head span {
    font-size: 11px;
  }
  .scroll {
    margin-top: 7px;
  }
}
@media (max-width: 390px) {

  .panel-nav {
    gap: 0;
  }
  .panel-nav button {
    padding-inline: 1px;
  }
}
</style>
