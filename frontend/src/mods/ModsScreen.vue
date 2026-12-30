<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from "vue";
import ModList from "./ModList.vue";
import ModPage from "./ModPage.vue";
import type { ModsStore } from "./store";
import "./mods.css";
const props = defineProps<{ store: ModsStore }>();
const el = ref<HTMLElement>();
async function arrive() {
  await nextTick();
  if (props.store.state.dialog) return;
  el.value
    ?.querySelector<HTMLElement>('[data-k="title"]')
    ?.focus({ preventScroll: true });
  el.value?.scrollIntoView({ block: "start" });
}
onMounted(arrive);
watch(() => props.store.state.screen + props.store.state.pageId, arrive);
</script>
<template>
  <div
    ref="el"
    class="mt screen"
    :lang="store.lang"
    :inert="!!store.state.dialog"
  >
    <ModPage v-if="store.state.screen === 'page'" :store="store" />
    <ModList v-else :store="store" />
  </div>
</template>
