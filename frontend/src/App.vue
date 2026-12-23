<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, shallowRef } from "vue";
import { Camera, gestures } from "./map/camera";
import { renderer } from "./map/render";
import { kinds, type Place } from "./map/poi";
import { pois } from "./map-content";
import { useConnection, post } from "./connection/live";
import { motion, nextTurn, angleDelta } from "./navigation";
import DriveCard from "./navigation/DriveCard.vue";
import "./map.css";
import {
  Search,
  Settings2,
  Layers,
  LocateFixed,
  Navigation,
  Route,
  Plus,
  Minus,
} from "@lucide/vue";
import PlaceCard from "./map/PlaceCard.vue";
import ConnectionForm, { type Settings } from "./connection/ConnectionForm.vue";
const connection = ref<{
  udp: Settings;
  links: string[];
  listening: boolean;
}>();
const problem = ref("");
async function settings() {
  if (panel.value === "settings") {
    panel.value = "";
    return;
  }
  connection.value = await (await fetch("/api/settings")).json();
  problem.value = "";
  panel.value = "settings";
}
async function save(c: Settings) {
  try {
    await post("settings", c);
    panel.value = "";
  } catch (e) {
    problem.value = String(e);
  }
}
const el = ref<HTMLCanvasElement>(),
  mode = ref("free"),
  panel = ref(""),
  query = ref("");
const { frame, connect, error } = useConnection();
const cam = new Camera(),
  track = motion();
const selected = shallowRef<Place>(),
  hovered = shallowRef<Place>();
const enabled = ref(Object.keys(kinds));
let view: ReturnType<typeof renderer>, input: ReturnType<typeof gestures>;
let raf = 0,
  dirty = true,
  last = 0,
  first = true;
const turn = shallowRef<ReturnType<typeof nextTurn>>();
const matches = computed(() =>
  pois
    .filter((p) => p.name.toLowerCase().includes(query.value.toLowerCase()))
    .slice(0, 20),
);
function draw() {
  dirty = true;
}
function free() {
  mode.value = "free";
  panel.value = "";
  selected.value = undefined;
  hovered.value = undefined;
  first = false;
}
function pick(p: Place) {
  panel.value = "";
  selected.value = p;
  hovered.value = undefined;
}
let previous = performance.now();
function animate(now: number) {
  const dt = Math.max(0, Math.min(64, now - previous));
  previous = now;
  const pose = frame.value?.position_cm ? track.sample(now) : undefined;
  if (!pose && mode.value !== "free") mode.value = "free";
  const driving = mode.value === "drive" && !!pose;
  const target = driving ? 1 : 0;
  const changing = cam.tilt.amount !== target;
  if (dirty || changing || (pose && now - last < 700)) {
    const focus = cam.focus;
    const keep =
      changing && mode.value === "free" && focus ? cam.at(...focus) : null;
    const step = Math.min(1, dt / 430);
    cam.tilt.amount = driving
      ? Math.min(1, cam.tilt.amount + step)
      : Math.max(0, cam.tilt.amount - step);
    if (pose && mode.value !== "free") {
      cam.x = pose.x;
      cam.y = pose.y;
    }
    if (driving) {
      const desired =
        7.15 -
        Math.min(1.65, Math.max(0, (frame.value!.speed_kmh - 20) / 80)) +
        cam.zoomOffset;
      cam.zoom += (desired - cam.zoom) * (1 - Math.exp(-dt / 310));
      cam.angle +=
        angleDelta(cam.angle, -Math.PI / 2 - pose.yaw) *
        (1 - Math.exp(-dt / 105));
    } else {
      cam.angle = cam.tilt.amount
        ? cam.angle +
          angleDelta(cam.angle, 0) *
            Math.min(1, step / (cam.tilt.amount + step))
        : 0;
      if (keep && focus) cam.lock(keep, ...focus);
    }
    view.paint(frame.value, pose, enabledSet.value);
    dirty = false;
  }
  raf = requestAnimationFrame(animate);
}
const enabledSet = computed(() => new Set(enabled.value));
watch(enabledSet, draw);
watch(frame, (a, old) => {
  if (a?.points_cm !== old?.points_cm) turn.value = a && nextTurn(a);
  if (a?.position_cm) {
    last = performance.now();
    track.push(a, last);
    if (first) {
      cam.zoom = 5;
      if (a.target) drive();
      else mode.value = "follow";
      first = false;
    }
  }
  draw();
});
async function destination(p?: Place) {
  try {
    await post("target", p ? [p.x, p.y] : null);
    selected.value = undefined;
    error.value = "";
    if (p && frame.value?.position_cm) {
      drive();
    }
    draw();
  } catch (e) {
    error.value = String(e);
  }
}
function overview() {
  const a = frame.value;
  if (!a?.points_cm?.length || !a.target) return;
  free();
  const pts = [a.position_cm, ...a.points_cm, a.target];
  const x = pts.map((p) => p[0]),
    y = pts.map((p) => p[1]);
  cam.x = (Math.min(...x) + Math.max(...x)) / 2;
  cam.y = (Math.min(...y) + Math.max(...y)) / 2;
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
            (innerWidth - 144) / Math.max(1, Math.max(...x) - Math.min(...x)),
            (innerHeight - 230) / Math.max(1, Math.max(...y) - Math.min(...y)),
          ),
      ),
    ),
  );
  draw();
}
function drive() {
  input.stop();
  cam.focus = undefined;
  cam.zoomOffset = 0;
  mode.value = "drive";
  draw();
}
function cycle() {
  if (mode.value === "drive") {
    free();
    cam.focus = undefined;
    draw();
  } else drive();
}
function zoom(delta: number) {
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
    (x, y) => {
      const p = view.hit(x, y),
        [u, v] = cam.at(x, y);
      return () =>
        pick(p || { k: "pin", name: "Dropped pin", x: u, y: v, src: "" });
    },
    (x, y) => (hovered.value = view.hit(x, y)),
  );
  window.addEventListener("resize", draw);
  raf = requestAnimationFrame(animate);
  try {
    await connect();
    await view.load();
    turn.value = frame.value && nextTurn(frame.value);
  } catch (e) {
    error.value = String(e);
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
  <header>
    <Search :size="21" /><input
      v-model="query"
      placeholder="Where to?"
      @focus="panel = 'search'"
      @input="panel = 'search'"
      @keydown.esc="panel = ''"
    /><button @click="settings" aria-label="Connection">
      <Settings2 :size="21" />
    </button>
  </header>
  <nav>
    <button
      aria-label="Layers"
      @click="panel = panel === 'layers' ? '' : 'layers'"
    >
      <Layers :size="21" />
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
        mode = 'follow';
        cam.zoom = 5.5;
        draw();
      "
    >
      <LocateFixed :size="21" />
    </button>
    <button
      aria-label="Driving view"
      title="2.5D driving view"
      :aria-pressed="mode === 'drive'"
      :disabled="!frame?.position_cm"
      :class="{ active: mode === 'drive' }"
      @click="cycle"
    >
      <Navigation :size="21" />
    </button>
    <button
      v-if="frame?.points_cm?.length"
      aria-label="Full route"
      @click="overview"
    >
      <Route :size="21" />
    </button>
  </nav>
  <aside v-if="panel === 'layers'">
    <b>Map layers</b
    ><label v-for="([name], key) in kinds" :key="key"
      ><input type="checkbox" v-model="enabled" :value="key" />
      {{ name }}</label
    >
  </aside>
  <aside v-if="panel === 'search'">
    <button
      class="result"
      v-for="p in matches"
      @click="
        free();
        pick(p);
        cam.x = p.x;
        cam.y = p.y;
        cam.zoom = 6;
        draw();
      "
    >
      {{ p.name }} <small>{{ kinds[p.k][0] }}</small></button
    ><span v-if="!matches.length">No places found</span>
  </aside>
  <aside v-if="panel === 'settings' && connection">
    <ConnectionForm
      :value="connection.udp"
      :links="connection.links"
      :listening="connection.listening"
      :sender="frame?.sender"
      :error="problem"
      @close="panel = ''"
      @save="save"
    />
  </aside>
  <PlaceCard
    v-if="(selected || hovered) && !panel"
    :p="(selected || hovered)!"
    :selected="!!selected"
    @choose="destination(selected)"
    @cancel="selected = undefined"
  />
  <div class="hud">
    <DriveCard
      :unreachable="frame?.unreachable"
      :speed="frame?.speed_kmh"
      :destination="!!frame?.target"
      :distance="frame?.meters"
      :minutes="frame?.minutes"
      :turn="turn?.label"
      :turn-distance="turn?.distance"
      @stop="destination()"
    />
  </div>
  <footer v-if="error" @click="error = ''">{{ error }}</footer>
</template>
