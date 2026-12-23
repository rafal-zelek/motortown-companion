<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, shallowRef } from "vue";
import { Camera, gestures } from "./map/camera";
import { renderer } from "./map/render";
import { kinds, type Place } from "./map/poi";
import { pois } from "./map-content";
import { useConnection, post } from "./connection/live";
import { motion, nextTurn } from "./navigation";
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
function animate(now: number) {
  const pose = frame.value?.position_cm ? track.sample(now) : undefined;
  if (dirty || (pose && now - last < 700)) {
    if (pose && mode.value !== "free") {
      cam.x = pose.x;
      cam.y = pose.y;
    }
    if (!pose && mode.value !== "free") mode.value = "free";
    if (!pose || mode.value === "follow") {
      cam.angle = 0;
      cam.anchor = 0.5;
    } else if (mode.value === "drive") {
      cam.angle = -Math.PI / 2 - pose.yaw;
      cam.anchor = 0.68;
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
      mode.value = "follow";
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
      mode.value = "drive";
      cam.zoom = 6.5;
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
  cam.anchor = 0.48;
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
function cycle() {
  mode.value = mode.value === "drive" ? "free" : "drive";
  if (mode.value === "free") {
    cam.angle = 0;
    cam.anchor = 0.5;
  }
  cam.zoom = mode.value === "drive" ? 6.5 : 5;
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
    <button aria-label="Zoom in" @click="input.scale(1)">
      <Plus :size="21" />
    </button>
    <button aria-label="Zoom out" @click="input.scale(-1)">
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
