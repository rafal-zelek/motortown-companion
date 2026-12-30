<script setup lang="ts">
/** The "Mods" row of the launcher's status card. */
import { computed } from "vue";
import { ArrowDownToLine, Puzzle, TriangleAlert, Wrench } from "@lucide/vue";
import type { ModsStore } from "./store";
import "./mods.css";
const props = defineProps<{ store: ModsStore }>();
const overview = computed(() => props.store.state.overview);
const mods = computed(() => props.store.allMods.value);
const broken = computed(() =>
  mods.value.find((m) => m.state === "needsRepair"),
);
const installed = computed(
  () => mods.value.filter((m) => m.installedVersion).length,
);
const updates = computed(
  () => mods.value.filter((m) => m.state === "updateAvailable").length,
);
const gps = computed(() =>
  mods.value.find((m) => m.id === overview.value?.gpsModId),
);
const status = computed(() => {
  const t = props.store.t;
  if (!overview.value)
    return {
      text: t(props.store.state.loadError ? "mods.loadError" : "mods.loading"),
      tone: "",
    };
  if (broken.value) return { text: t("st.broken"), tone: "warn" };
  if (updates.value)
    return { text: t("home.updates", { n: updates.value }), tone: "new" };
  return installed.value
    ? { text: t("home.installed", { n: installed.value }), tone: "ok" }
    : { text: t("home.none"), tone: "" };
});
/** One line under the row; the most urgent thing wins. */
const hint = computed(() => {
  const t = props.store.t;
  if (!overview.value) return { text: "", warn: false };
  if (broken.value) return { text: t("home.broken"), warn: false };
  const changed = mods.value.filter((m) => m.gameChanged);
  if (changed.length)
    return {
      text:
        changed.length === 1
          ? t("home.gameChanged", { name: changed[0].name })
          : t("home.gameChangedMany", { n: changed.length }),
      warn: true,
    };
  return {
    text: t(
      gps.value?.installedVersion ? "home.updateHint" : "home.gpsMissing",
    ),
    warn: false,
  };
});
</script>
<template>
  <div class="mt" :lang="store.lang">
    <div class="row">
      <Puzzle aria-hidden="true" />{{ store.t("home.mods") }}
      <span class="stat" :class="status.tone" role="status">{{
        status.text
      }}</span>
    </div>
    <div class="homemods">
      <p>
        <TriangleAlert v-if="hint.warn" aria-hidden="true" />{{ hint.text }}
      </p>
      <div class="acts">
        <button
          v-if="broken"
          type="button"
          class="primary"
          data-k="h-fix"
          @click="store.run('repair', broken.id)"
        >
          <Wrench aria-hidden="true" />{{ store.t("act.repair") }}
        </button>
        <button
          v-else-if="gps?.state === 'notInstalled' && !installed"
          type="button"
          class="primary"
          data-k="h-gps"
          :aria-label="store.t('act.install') + ': ' + gps.name"
          @click="store.run('install', gps.id)"
        >
          <ArrowDownToLine aria-hidden="true" />{{ store.t("act.install") }}
        </button>
        <button
          type="button"
          data-k="h-mods"
          :class="{ primary: updates && !broken }"
          @click="store.openMods()"
        >
          {{ store.t("home.open") }}
        </button>
      </div>
    </div>
  </div>
</template>
