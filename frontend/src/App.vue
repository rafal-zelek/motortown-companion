<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, shallowRef } from "vue";
import { phone, focused, notice, setupPhone } from "./phone";
import { Camera, gestures, reducedMotion } from "./map/camera";
import { renderer } from "./map/render";
import { droppedPin, kinds, type Place } from "./map/poi";
import { pois } from "./map-content";
import { useConnection, post } from "./connection/live";
import { sentence } from "./connection/errors";
import Toast from "./map/Toast.vue";
import { motion, nextTurn, angleDelta } from "./navigation";
import TurnGuide from "./navigation/TurnGuide.vue";
import DriveCard from "./navigation/DriveCard.vue";
import "./map.css";
import {
  ChartNoAxesCombined,
  Search,
  MapPin,
  LocateFixed,
  Navigation,
  Route,
  Plus,
  Minus,
} from "@lucide/vue";
import { isTown } from "./map/clusters";
import GroupList from "./map/GroupList.vue";
import SearchPanel from "./map/SearchPanel.vue";
import { findPlaces, title } from "./map/search";
import { emptyFilter, fits } from "./map/cargo";
import PoiSelector from "./map/PoiSelector.vue";
import PlaceCard from "./map/PlaceCard.vue";
function showPanel(next: "" | "poi" | "search" | "cluster") {
  input?.cancelTap();
  selected.value = undefined;
  hovered.value = undefined;
  panel.value = next;
  draw();
}
function dismiss() {
  hovered.value = undefined;
  if (!panel.value && !selected.value) return false;
  showPanel("");
  if (document.activeElement instanceof HTMLElement)
    document.activeElement.blur();
  return true;
}
const hosted = import.meta.env.MODE === "static";
async function market() {
  await commitEnd();
  location.assign("/?market&dedicated");
}
const el = ref<HTMLCanvasElement>(),
  mode = ref("free"),
  panel = ref(""),
  query = ref("");
const { frame, connect, connected } = useConnection();
const offline = computed(() => connected.value === false);
const error = ref("");
const cam = new Camera(),
  track = motion();
const selected = shallowRef<Place>(),
  hovered = shallowRef<Place>();
const cargo = ref(emptyFilter());
const ordered = Object.keys(kinds).flatMap((k) =>
  pois.filter((p) => p.k === k),
);
const filtering = computed(
  () => !!(cargo.value.storage || cargo.value.exports || cargo.value.accepts),
);
const filtered = computed(() =>
  ordered.filter((p) => isTown(p) || fits(p, cargo.value)),
);
const nearby = shallowRef<Place[]>([]);
const keys = Object.keys(kinds);
const enabled = ref(
  keys.filter((k) => localStorage.getItem("poi:" + k) !== "off"),
);
watch(enabled, (values) => {
  for (const k of keys)
    localStorage.setItem("poi:" + k, values.includes(k) ? "on" : "off");
});
let view: ReturnType<typeof renderer>, input: ReturnType<typeof gestures>;
let raf = 0,
  dirty = true,
  last = 0,
  first = true;
const preview = shallowRef<Place[]>([]);
function underAim() {
  return view.hit(innerWidth / 2, innerHeight / 2, 6) ?? [];
}
const turn = shallowRef<ReturnType<typeof nextTurn>>();
// Roughly ten seconds of warning, with a minimum approach distance in town.
const approach = computed(() => {
  const t = turn.value,
    a = shown.value;
  if (
    !t ||
    !a?.target ||
    !a.position_cm ||
    mode.value === "free" ||
    panel.value ||
    selected.value ||
    !a.meters ||
    a.meters < 25
  )
    return;
  const threshold = Math.max(120, Math.min(350, (a.speed_kmh / 3.6) * 10));
  if (t.distance <= threshold) return t;
});
const guidance = computed(() => {
  if (!phone) return approach.value;
  const a = shown.value;
  if (
    focused.value ||
    !a?.target ||
    !a.position_cm ||
    !a.meters ||
    a.meters < 25 ||
    a.unreachable
  )
    return;
  return (
    turn.value ?? {
      side: "straight" as const,
      label: "Continue ahead",
      distance: a.meters,
    }
  );
});
const category = ref(""),
  limitResults = ref(20);
// Distances are taken when the list changes, so rows do not move under a finger.
const origin = shallowRef<number[]>();
watch([panel, query, category], () => {
  origin.value = frame.value?.position_cm;
  limitResults.value = 20;
});
watch(query, (text) => {
  if (text) category.value = "";
});
const towns = pois.filter(isTown);
const listing = computed(
  () => !!(query.value || category.value || filtering.value),
);
const matches = computed(() =>
  findPlaces(
    filtering.value ? filtered.value.filter((p) => !isTown(p)) : filtered.value,
    {
      query: query.value,
      kind: category.value,
      from: origin.value,
      towns,
      kindName: (k) => kinds[k][0],
    },
  ),
);
function draw() {
  dirty = true;
}
const overviewing = ref(false);
watch(overviewing, draw);
function free() {
  overviewing.value = false;
  mode.value = "free";
  dismiss();
  first = false;
}
const marker = ref<HTMLElement>();
watch(selected, draw);
function pick(p: Place, search = false) {
  input.stop();
  const base = cam.matrix().transformPoint(p);
  const screen = cam.tilt.project(base.x, base.y);
  free();
  if (search) cam.zoom = Math.max(6, cam.zoom);
  const x =
    innerHeight <= 500
      ? innerWidth * 0.62
      : search
        ? innerWidth / 2
        : Math.min(innerWidth - 82, Math.max(28, screen.x));
  const y =
    innerHeight <= 500
      ? innerHeight * 0.54
      : search
        ? innerHeight * 0.34
        : Math.max(130, Math.min(innerHeight - 342, screen.y));
  cam.focus = [x, y];
  cam.lock([p.x, p.y], x, y);
  draw();
  selected.value = p;
  hovered.value = undefined;
}
let previous = performance.now();
// What the map shows: no route while an end can still be undone.
const shown = computed(() =>
  ending.value && frame.value
    ? { ...frame.value, target: null, points_cm: null }
    : frame.value,
);
function animate(now: number) {
  const dt = Math.max(0, Math.min(64, now - previous));
  previous = now;
  const pose = frame.value?.position_cm ? track.sample(now) : undefined;
  const driving = mode.value === "drive" && !!pose;
  const target = driving ? 1 : 0;
  const changing = cam.tilt.amount !== target;
  if (dirty || changing || (pose && now - last < 700)) {
    const focus = cam.focus;
    const keep =
      changing && mode.value === "free" && focus ? cam.at(...focus) : null;
    const snap = reducedMotion();
    const step = snap ? 1 : Math.min(1, dt / 430);
    cam.tilt.amount = driving
      ? Math.min(1, cam.tilt.amount + step)
      : Math.max(0, cam.tilt.amount - step);
    if (pose && mode.value !== "free") {
      cam.x = pose.x;
      cam.y = pose.y;
    }
    if (driving) {
      let desired =
        (phone ? 7.32 : 7.15) -
        Math.min(1.65, Math.max(0, (frame.value!.speed_kmh - 20) / 80)) +
        cam.zoomOffset;
      if (approach.value && !approach.value.offCourse) {
        // Keep the junction ahead of the car and below the instruction panel.
        const margin = Math.max(60, innerHeight * cam.anchor - 195);
        const plane = cam.tilt.inverse(
          innerWidth / 2,
          innerHeight * cam.anchor - margin,
        );
        const span = innerHeight * cam.anchor - plane.y;
        const fit = Math.log2(
          (span * 2200000) /
            (256 * 100 * Math.max(40, approach.value.distance)),
        );
        desired = Math.min(fit, 7.85 + cam.zoomOffset);
      }
      cam.zoom += (desired - cam.zoom) * (snap ? 1 : 1 - Math.exp(-dt / 310));
      cam.angle +=
        angleDelta(cam.angle, -Math.PI / 2 - pose.yaw) *
        (snap ? 1 : 1 - Math.exp(-dt / 105));
    } else {
      cam.angle = cam.tilt.amount
        ? cam.angle +
          angleDelta(cam.angle, 0) *
            Math.min(1, step / (cam.tilt.amount + step))
        : 0;
      if (keep && focus) cam.lock(keep, ...focus);
    }
    view.paint(
      shown.value,
      pose,
      enabledSet.value,
      filtered.value,
      night.value,
      approach.value?.point,
      overviewing.value,
    );
    if (focused.value && !panel.value && !selected.value) {
      const hit = underAim();
      if (
        hit.length !== preview.value.length ||
        hit.some((p, i) => p !== preview.value[i])
      )
        preview.value = hit;
    } else if (preview.value.length) preview.value = [];
    if (marker.value && selected.value) {
      const base = cam.matrix().transformPoint(selected.value);
      const { x, y } = cam.tilt.project(base.x, base.y);
      marker.value.style.transform =
        "translate3d(" + x + "px," + y + "px,0) translate(-50%,-100%)";
    }
    dirty = false;
  }
  raf = requestAnimationFrame(animate);
}
const enabledSet = computed(() => new Set(enabled.value));
watch([enabledSet, filtered], draw);
const limit = ref(0);
const night = ref(false);
const minimapKinds = [
  "",
  "Quest",
  "Cargo",
  "Mail",
  "Passenger",
  "Bus stop",
  "Towing",
  "Police / getaway",
  "Fire",
  "Escort",
  "Event",
  "Manual",
];
const minimap = computed(() => {
  const a = frame.value;
  if (!a?.gameGPS || a.target || !a.destination_kind) return;
  return minimapKinds[a.destination_kind] ?? "Unknown";
});
// The place this page last sent. The game may snap its marker a few metres away.
const sent = shallowRef<Place>();
const targetName = computed(() => targetKey.value && nameAt(targetKey.value));
const targetKey = computed(() => frame.value?.target?.slice(0, 2).join(","));
function nameAt(key: string) {
  const [x, y] = key.split(",").map(Number);
  const near = (p: Place, cm: number) => Math.hypot(p.x - x, p.y - y) < cm;
  if (sent.value && near(sent.value, 5000)) return title(sent.value);
  const known = pois.find((p) => near(p, 100));
  return known ? title(known) : droppedPin(x, y, pois).name;
}
const confirmation = ref("");
let confirmationTimer = 0;
function confirm(text: string) {
  confirmation.value = text;
  clearTimeout(confirmationTimer);
  confirmationTimer = window.setTimeout(() => (confirmation.value = ""), 3000);
}
const targetLabel = computed(() => {
  const a = frame.value;
  if (!a?.target || a.arrived) return;
  if (!a.gameRoute || (sent.value && targetName.value === title(sent.value)))
    return targetName.value;
  const slot = a.routeSlot;
  if (slot === undefined) return "Game GPS";
  const kind = slot === 0 ? "Missions" : slot >= 79 ? "Manual" : "Job";
  const source =
    a.routeSource === "autopilot"
      ? "Autopilot · "
      : a.routeSource === "minimap"
        ? "Minimap · "
        : "";
  return source + kind + " #" + slot;
});
watch(night, (on) => document.documentElement.classList.toggle("night", on));
watch(frame, (a) => {
  const hour = a?.time_of_day_h;
  if (hour !== undefined) night.value = hour < 6 || hour >= 19;
  limit.value = a?.position_cm
    ? Math.round(
        a.road_speed_limit_kmh ??
          view.estimate(a.position_cm[0], a.position_cm[1]),
      )
    : 0;
  turn.value = a && nextTurn(a, turn.value?.offCourse);
  if (a?.position_cm) {
    last = performance.now();
    track.push(a, last);
    if (first) {
      cam.zoom = 5;
      if (a.target || phone) drive();
      else mode.value = "follow";
      first = false;
    }
  }
  draw();
});
const placing = ref(false);
// "End navigation" waits a few seconds, so a mis-tap can be taken back.
const undoMs = 5000;
const ending = ref(false);
let endTimer = 0;
function end() {
  ending.value = true;
  endTimer = window.setTimeout(commitEnd, undoMs);
  draw();
}
function undoEnd() {
  clearTimeout(endTimer);
  ending.value = false;
  draw();
}
async function commitEnd() {
  if (!ending.value) return;
  clearTimeout(endTimer);
  await destination();
  ending.value = false;
  draw();
}
// A lost link or a destination set elsewhere makes the pending end stale.
watch([offline, targetKey], () => {
  if (ending.value) undoEnd();
});
// With the game mod running the destination goes in as an in-game waypoint,
// from any device that can reach the companion.
const gameTarget = computed(() => !!frame.value?.gameGPS);
async function destination(p?: Place) {
  if (placing.value) return;
  // A new destination replaces the one being ended.
  if (p) undoEnd();
  placing.value = true;
  try {
    await post(
      p && gameTarget.value ? "game-target" : "target",
      p ? [p.x, p.y] : null,
    );
    selected.value = undefined;
    error.value = "";
    if (p) {
      sent.value = p;
      query.value = "";
      category.value = "";
      confirm("Destination set: " + title(p));
      if (frame.value?.position_cm) drive();
    }
    draw();
  } catch (e) {
    error.value = sentence(e);
  } finally {
    placing.value = false;
  }
}
// The part of the screen not covered by the search field, buttons and card,
// with room for a marker around the edges.
function clearArea() {
  const box = (selector: string) => {
    const r = document.querySelector(selector)?.getBoundingClientRect();
    return r && r.height ? r : undefined;
  };
  const margin = 24;
  const top = (box("#app > header")?.bottom ?? 0) + margin,
    bottom = (box(".hud")?.top ?? innerHeight) - margin,
    left = margin,
    right = (box("#app > nav")?.left ?? innerWidth) - margin;
  return {
    x: (left + right) / 2,
    y: (top + bottom) / 2,
    width: Math.max(80, right - left),
    height: Math.max(80, bottom - top),
  };
}
function overview() {
  const a = frame.value;
  if (!a?.points_cm?.length || !a.target) return;
  dismiss();
  free();
  overviewing.value = true;
  const pts = [a.position_cm, ...a.points_cm, a.target];
  const x = pts.map((p) => p[0]),
    y = pts.map((p) => p[1]);
  const area = clearArea();
  cam.focus = undefined;
  cam.tilt.amount = 0;
  cam.angle = 0;
  cam.zoom = Math.max(
    1,
    Math.min(
      7,
      Math.log2(
        (2200000 / 256) *
          Math.min(
            area.width / Math.max(1, Math.max(...x) - Math.min(...x)),
            area.height / Math.max(1, Math.max(...y) - Math.min(...y)),
          ),
      ),
    ),
  );
  cam.lock(
    [
      (Math.min(...x) + Math.max(...x)) / 2,
      (Math.min(...y) + Math.max(...y)) / 2,
    ],
    area.x,
    area.y,
  );
  draw();
}
function drive() {
  overviewing.value = false;
  input.stop();
  cam.focus = undefined;
  cam.zoomOffset = 0;
  mode.value = "drive";
  draw();
}
function cycle() {
  dismiss();
  if (mode.value === "drive") {
    free();
    cam.focus = undefined;
    draw();
  } else drive();
}
function zoom(delta: number) {
  overviewing.value = false;
  dismiss();
  if (mode.value === "drive") cam.setDriveZoom(delta);
  else input.scale(delta);
  draw();
}
onMounted(async () => {
  view = renderer(el.value!, cam, draw);
  input = gestures(
    el.value!,
    cam,
    draw,
    free,
    dismiss,
    (x, y) => {
      const p = view.hit(x, y),
        [u, v] = cam.at(x, y);
      if (p && p.length > 1)
        return () => {
          input.stop();
          free();
          nearby.value = p;
          showPanel("cluster");
          draw();
        };
      return () => pick(p?.[0] || droppedPin(u, v, pois));
    },
    (x, y) => {
      if (panel.value || selected.value) return;
      if (phone) return;
      const hit = view.hit(x, y);
      hovered.value = hit?.length === 1 ? hit[0] : undefined;
    },
  );
  {
    const link = new URLSearchParams(location.search);
    if (link.has("pickup")) {
      const [x, y] = link.get("pickup")!.split(",").map(Number);
      if (Number.isFinite(x) && Number.isFinite(y))
        pick(
          pois.find((p) => p.x === x && p.y === y) ?? droppedPin(x, y, pois),
          true,
        );
    }
  }
  setupPhone({
    panel: () => panel.value || (selected.value ? "place" : ""),
    back: dismiss,
    drive,
    open: showPanel,
    pick: () => {
      const x = innerWidth / 2,
        y = innerHeight / 2,
        p = underAim();
      if (p && p.length > 1) {
        nearby.value = p;
        showPanel("cluster");
        return;
      }
      pick(p?.[0] ?? droppedPin(...cam.at(x, y), pois));
    },
    pan: (dx, dy, dz) => {
      if (mode.value === "drive" && !dx && !dy) {
        cam.setDriveZoom(dz);
        draw();
        return;
      }
      const x = innerWidth / 2,
        y = innerHeight / 2;
      const point = cam.at(x + dx, y + dy);
      input.stop();
      free();
      cam.focus = [x, y];
      cam.zoom = Math.min(8, Math.max(1, cam.zoom + dz));
      cam.lock(point, x, y);
      draw();
    },
  });
  window.addEventListener("resize", draw);
  raf = requestAnimationFrame(animate);
  try {
    if (!hosted) void connect();
    await view.load();
    turn.value = frame.value && nextTurn(frame.value);
  } catch (e) {
    error.value = sentence(e);
  }
});
onUnmounted(() => {
  cancelAnimationFrame(raf);
  input?.stop();
  view?.destroy();
  window.removeEventListener("resize", draw);
});
</script>
<template>
  <canvas id="map" ref="el" aria-label="Jeju road map" />
  <div v-if="focused && !selected && !panel" class="aim" />
  <section
    class="aim-preview"
    v-if="focused && preview.length && !panel && !selected"
  >
    <strong>{{ title(preview[0]) }}</strong>
    <span v-if="preview.length > 1"
      >+{{ preview.length - 1 }} nearby · A to browse</span
    >
    <template v-else>
      <span>{{ kinds[preview[0].k][0] }} · A for details</span>
      <small v-if="preview[0].produces?.length"
        >Exports · {{ preview[0].produces?.join(", ") }}</small
      >
      <small v-if="preview[0].accepts?.length"
        >Accepts · {{ preview[0].accepts?.join(", ") }}</small
      >
    </template>
  </section>
  <div v-if="focused || notice" class="pad-help">
    {{
      notice ||
      (panel || selected
        ? "D-pad · Navigate   A · Select   B · Back"
        : "A · Select　X · Search　LB · POI　Y · Drive　B · Exit")
    }}
  </div>
  <header>
    <Search :size="21" /><input
      v-model="query"
      placeholder="Where to?"
      @focus="showPanel('search')"
      @input="showPanel('search')"
      @keydown.esc="dismiss"
    />
  </header>
  <TurnGuide
    v-if="guidance"
    class="approach"
    :side="guidance.side"
    :label="guidance.label"
    :distance="guidance.distance"
    :lanes="approach?.lanes"
  />
  <nav @pointerdown="input.cancelTap()">
    <button
      aria-label="Points of interest"
      title="Points of interest"
      :aria-expanded="panel === 'poi'"
      :class="{ active: panel === 'poi', filtered: filtering }"
      @click="showPanel(panel === 'poi' ? '' : 'poi')"
    >
      <MapPin :size="19" /><span>POI</span>
    </button>
    <!-- Market has no controller support, so the in-game overlay omits it. -->
    <button v-if="!phone" aria-label="Cargo market" @click="market">
      <ChartNoAxesCombined :size="19" /><span>Market</span>
    </button>
    <button aria-label="Zoom in" @click="zoom(1)">
      <Plus :size="21" />
    </button>
    <button aria-label="Zoom out" @click="zoom(-1)">
      <Minus :size="21" />
    </button>
    <button
      aria-label="Follow car"
      :disabled="!frame?.position_cm"
      :class="{ active: mode === 'follow' }"
      @click="
        dismiss();
        overviewing = false;
        mode = 'follow';
        cam.zoom = 5.5;
        draw();
      "
    >
      <LocateFixed :size="19" /><span>Follow</span>
    </button>
    <button
      aria-label="Driving view"
      title="2.5D driving view"
      :aria-pressed="mode === 'drive'"
      :disabled="!frame?.position_cm"
      :class="{ active: mode === 'drive' }"
      @click="cycle"
    >
      <Navigation :size="19" /><span>Drive</span>
    </button>
    <button
      v-if="shown?.points_cm?.length"
      aria-label="Full route"
      @click="overview"
    >
      <Route :size="19" /><span>Route</span>
    </button>
  </nav>
  <PoiSelector
    v-if="panel === 'poi'"
    v-model="enabled"
    v-model:cargo="cargo"
    :places="pois"
    @close="dismiss"
  />
  <GroupList
    v-if="panel === 'cluster'"
    :places="nearby"
    @close="dismiss"
    @pick="pick($event, true)"
  />
  <SearchPanel
    v-if="panel === 'search'"
    :results="matches"
    :listing="listing"
    :limit="limitResults"
    :category="category"
    :chips="!query"
    @category="category = $event"
    @more="limitResults += 20"
    @pick="pick($event, true)"
  />
  <div
    v-show="selected && !panel"
    ref="marker"
    class="selected-pin"
    aria-label="Selected location"
  >
    <svg viewBox="0 0 40 52">
      <path
        d="M20 50C17 44 2 32 2 20a18 18 0 1 1 36 0C38 32 23 44 20 50Z"
        fill="#ed365b"
        stroke="white"
        stroke-width="3"
      />
      <circle cx="20" cy="20" r="7" fill="white" />
    </svg>
  </div>
  <PlaceCard
    v-if="(selected || hovered) && !panel"
    :p="(selected || hovered)!"
    :selected="!!selected"
    :game-target="gameTarget"
    :read-only="hosted"
    :placing="placing"
    :offline="offline"
    @choose="destination(selected)"
    @cancel="dismiss"
  />
  <div class="hud">
    <DriveCard
      :trip-only="phone"
      :offline="offline"
      :target-label="targetLabel"
      :ending="ending"
      :minimap="minimap"
      :minimap-meters="frame?.destination_distance_m"
      :arrived="frame?.arrived"
      :unreachable="frame?.unreachable"
      :speed="frame?.speed_kmh"
      :limit="limit"
      :estimated="frame?.road_speed_limit_kmh === undefined"
      :destination="!!shown?.target"
      :distance="frame?.meters"
      :minutes="frame?.minutes"
      :turn="approach ? 'On route' : turn?.label"
      :turn-distance="approach || turn?.offCourse ? undefined : turn?.distance"
      @stop="end"
      @undo="undoEnd"
    />
  </div>
  <Toast v-if="error" error :message="error" @dismiss="error = ''" />
  <Toast v-else-if="confirmation" :message="confirmation" />
</template>
