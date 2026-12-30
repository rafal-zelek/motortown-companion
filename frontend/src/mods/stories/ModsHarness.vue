<script setup lang="ts">
/** The whole launcher at its window size, on the mock API, in one scenario. */
import { onBeforeUnmount, onMounted, ref } from "vue";
import Launcher from "../../Launcher.vue";
import type { Lang } from "../i18n";
import { scenarioMock, type ScenarioName } from "../mock/scenarios";
import { createModsStore } from "../store";

const props = withDefaults(
  defineProps<{
    scenario: ScenarioName;
    lang?: Lang;
    width?: number;
    height?: number;
  }>(),
  { lang: "en", width: 468, height: 655 },
);
const { mock, play } = scenarioMock(props.scenario, { speed: 0.3 });
const store = createModsStore(mock, props.lang);
const gameRunning = ref(mock.state.game);
onMounted(() => play(store));
onBeforeUnmount(() => store.dispose());
</script>
<template>
  <label>
    <input
      v-model="gameRunning"
      type="checkbox"
      @change="mock.state.game = gameRunning"
    />
    Motor Town is running
  </label>
  <div
    class="mt-window"
    :style="{ width: width + 'px', height: height + 'px' }"
  >
    <div class="mt-scroll">
      <Launcher :mods="store" />
    </div>
  </div>
</template>
<style>
body {
  overflow: auto;
}
/* A transform keeps the dialogs inside the pretend window. */
.mt-window {
  position: relative;
  transform: translateZ(0);
  overflow: clip;
  max-width: 100%;
  background: #f1f4fb;
  border: 1px solid #dfe4f0;
}
.mt-scroll {
  height: 100%;
  overflow: auto;
}
/* Storybook loads the map's page styles for its other stories; the launcher doesn't. */
.mt-window :is(header, footer, nav) {
  position: static;
  width: auto;
  padding: 0;
  background: none;
  border-radius: 0;
  box-shadow: none;
}
</style>
