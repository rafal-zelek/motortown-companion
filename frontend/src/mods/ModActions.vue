<script setup lang="ts">
import { ArrowDownToLine, Info, Trash2, Wrench } from "@lucide/vue";
import type { ModSummary } from "./api";
import type { ModsStore } from "./store";
const props = defineProps<{
  store: ModsStore;
  mod: ModSummary;
  /** On the mod's own page. */
  page?: boolean;
  /** Its repository was removed: there is no page to open. */
  orphan?: boolean;
}>();
/** In a list the button says which mod it acts on. */
const label = (action: string) =>
  props.page ? undefined : `${action}: ${props.mod.name}`;
</script>
<template>
  <div class="acts">
    <button
      v-if="mod.state === 'notInstalled'"
      type="button"
      class="primary"
      :data-k="'go:' + mod.id"
      :aria-label="label(store.t('act.install'))"
      @click="store.run('install', mod.id)"
    >
      <ArrowDownToLine aria-hidden="true" />{{ store.t("act.install") }}
    </button>
    <button
      v-if="mod.state === 'updateAvailable'"
      type="button"
      class="primary"
      :data-k="'go:' + mod.id"
      :aria-label="label(store.t('act.update'))"
      @click="store.run('update', mod.id)"
    >
      <ArrowDownToLine aria-hidden="true" />{{
        page
          ? store.t("act.updateTo", { v: mod.version })
          : store.t("act.update")
      }}
    </button>
    <button
      v-if="mod.state === 'needsRepair'"
      type="button"
      class="primary"
      :data-k="'go:' + mod.id"
      :aria-label="label(store.t('act.repair'))"
      @click="store.run('repair', mod.id)"
    >
      <Wrench aria-hidden="true" />{{ store.t("act.repair") }}
    </button>
    <button
      v-if="mod.block"
      type="button"
      :data-k="'why:' + mod.id"
      :aria-label="label(store.t('act.why'))"
      @click="store.why(mod)"
    >
      <Info aria-hidden="true" />{{ store.t("act.why") }}
    </button>
    <button
      v-if="!page && !orphan"
      type="button"
      :data-k="'det:' + mod.id"
      :aria-label="label(store.t('act.details'))"
      @click="store.openPage(mod.id)"
    >
      {{ store.t("act.details") }}
    </button>
    <button
      v-if="mod.installedVersion && (page || orphan)"
      type="button"
      class="danger"
      :data-k="'rm:' + mod.id"
      :aria-label="label(store.t('act.remove'))"
      @click="store.state.dialog = { type: 'removeMod', mod }"
    >
      <Trash2 aria-hidden="true" />{{ store.t("act.remove") }}
    </button>
  </div>
</template>
