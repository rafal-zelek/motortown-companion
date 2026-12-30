<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import { Focus, Layers, Minus, Plus } from "@lucide/vue";
import { Camera, gestures } from "../map/camera";
import { renderer } from "../map/render";
import { hitScene, paintScene, type Hit, type Scene } from "./scene.ts";
import type { XY } from "./places.ts";

const props = defineProps<{ scene: Scene; left: number; bottom: number }>();
const emit = defineEmits<{ pick: [hit: Hit | undefined]; fit: [] }>();
const regions = defineModel<boolean>("regions", { required: true });
const surface = ref<HTMLElement>(), base = ref<HTMLCanvasElement>(), overlay = ref<HTMLCanvasElement>(), broken = ref(false);
const cam = new Camera();
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let view: ReturnType<typeof renderer>, input: ReturnType<typeof gestures>;
let raf = 0, tween = 0, painted = "", hits: Hit[] = [], hovered: Hit | undefined;

function draw() {
  if (raf || !view) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    // Roads and terrain only change with the camera. New data repaints the light layer alone.
    const place = [cam.x, cam.y, cam.zoom, cam.angle, innerWidth, innerHeight, devicePixelRatio].join();
    if (place !== painted) {
      view.paint(undefined, undefined, new Set<string>(), [], false);
      painted = place;
    }
    const el = overlay.value!, dpr = Math.min(devicePixelRatio, 2);
    const width = Math.round(innerWidth * dpr), height = Math.round(innerHeight * dpr);
    if (el.width !== width) el.width = width;
    if (el.height !== height) el.height = height;
    const ctx = el.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    hits = paintScene(ctx, props.scene, cam.matrix(), cam.zoom, { left: props.left, top: 0, right: innerWidth, bottom: innerHeight - props.bottom }, hovered);
  });
}
const middle = () => ({ x: props.left + (innerWidth - props.left) / 2, y: (innerHeight - props.bottom) / 2 });

/** Moves the map so that all points fit in the part the panel leaves free. */
function frame(points: XY[], smooth = true) {
  if (!points.length || !input) return;
  input.stop();
  cancelAnimationFrame(tween);
  const cos = Math.cos(cam.angle), sin = Math.sin(cam.angle);
  const xs = points.map((p) => cos * p.x - sin * p.y), ys = points.map((p) => sin * p.x + cos * p.y);
  const span = (v: number[]) => Math.max(60000, Math.max(...v) - Math.min(...v));
  const mid = (v: number[]) => (Math.max(...v) + Math.min(...v)) / 2;
  const width = innerWidth - props.left, height = innerHeight - props.bottom, phone = !props.left;
  const from = { x: cam.x, y: cam.y, zoom: cam.zoom };
  cam.zoom = Math.max(-2, Math.min(6.6, Math.log2((2200000 / 256) * Math.min(Math.max(80, width - (phone ? 130 : 190)) / span(xs), Math.max(60, height - (phone ? 80 : 130)) / span(ys)))));
  const mx = mid(xs), my = mid(ys), at = middle();
  cam.lock([cos * mx + sin * my, -sin * mx + cos * my], phone ? at.x - 18 : at.x, at.y);
  const to = { x: cam.x, y: cam.y, zoom: cam.zoom };
  if (!smooth || calm.matches) return draw();
  const began = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - began) / 280)), ease = 1 - (1 - t) ** 3;
    cam.x = from.x + (to.x - from.x) * ease;
    cam.y = from.y + (to.y - from.y) * ease;
    cam.zoom = from.zoom + (to.zoom - from.zoom) * ease;
    draw();
    if (t < 1) tween = requestAnimationFrame(step);
  };
  tween = requestAnimationFrame(step);
}
function zoom(delta: number) {
  const { x, y } = middle();
  input.scale(delta, x, y);
}
defineExpose({ frame });
watch(() => [props.scene, props.left, props.bottom], draw);
const resized = () => { painted = ""; draw(); };
onMounted(() => {
  view = renderer(base.value!, cam, () => { painted = ""; draw(); });
  input = gestures(surface.value!, cam, draw, () => cancelAnimationFrame(tween), () => false,
    (x, y) => {
      const hit = hitScene(hits, x, y, matchMedia("(pointer: coarse)").matches ? 24 : 14);
      return () => emit("pick", hit);
    },
    (x, y) => {
      const hit = hitScene(hits, x, y, 12);
      if (hit?.id === hovered?.id) return;
      hovered = hit;
      surface.value!.style.cursor = hit ? "pointer" : "";
      draw();
    }, -2, true);
  window.addEventListener("resize", resized);
  view.load().catch(() => { broken.value = true; });
});
onUnmounted(() => {
  cancelAnimationFrame(raf);
  cancelAnimationFrame(tween);
  window.removeEventListener("resize", resized);
  view.destroy();
  input.stop();
});
</script>
<template>
  <div ref="surface" class="mk-map">
    <canvas id="map" ref="base" role="img" aria-label="Map of Jeju. Everything on it is also in the lists." />
    <canvas ref="overlay" class="mk-overlay" aria-hidden="true" />
  </div>
  <div class="mk-tools" :style="{ '--left': left + 'px' }">
    <button aria-label="Show all on the map" title="Show all" @click="emit('fit')"><Focus /></button>
    <button aria-label="Region bonuses" title="Region bonuses" :aria-pressed="regions" @click="regions = !regions"><Layers /></button>
    <button class="mk-zoom" aria-label="Zoom in" title="Zoom in" @click="zoom(1)"><Plus /></button>
    <button class="mk-zoom" aria-label="Zoom out" title="Zoom out" @click="zoom(-1)"><Minus /></button>
  </div>
  <p v-if="broken" class="mk-map-note" :style="{ '--left': left + 'px' }" role="status">Roads did not load. Reload the page to try again.</p>
</template>
<style scoped>
.mk-map { position: fixed; inset: 0; touch-action: none; background: #ace3f7; }
.mk-overlay { position: fixed; inset: 0; width: 100%; height: 100dvh; pointer-events: none; }
.mk-tools { position: fixed; z-index: 1; right: max(12px, env(safe-area-inset-right)); top: max(12px, env(safe-area-inset-top)); display: grid; gap: 8px; }
.mk-tools button { width: 46px; height: 46px; padding: 0; display: grid; place-items: center; border-radius: 14px; background: #fff; color: #19243a; box-shadow: 0 2px 10px #19243a33; }
.mk-tools button[aria-pressed="true"] { background: #5b3bd3; color: #fff; }
.mk-map-note { position: fixed; z-index: 1; top: 12px; left: calc(var(--left) + 16px); max-width: calc(100vw - var(--left) - 90px); margin: 0; padding: 10px 14px; border-radius: 12px; background: #fff0cf; color: #6b4000; font-size: 14px; }
@media (max-width: 740px) { .mk-zoom { display: none !important; } }
</style>
