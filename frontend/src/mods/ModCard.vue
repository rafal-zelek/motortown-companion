<script setup lang="ts">
import { Puzzle } from "@lucide/vue";
import type { ModSummary } from "./api";
import GameChanged from "./GameChanged.vue";
import { localized } from "./i18n";
import ModActions from "./ModActions.vue";
import ModIcon from "./ModIcon.vue";
import ModImage from "./ModImage.vue";
import StatePill from "./StatePill.vue";
import type { ModsStore } from "./store";
import { versionLine } from "./version-line";
defineProps<{ store: ModsStore; mod: ModSummary; orphan?: boolean }>();
</script>
<template>
  <article class="mod">
    <div v-if="mod.cover" class="cover" aria-hidden="true">
      <ModImage :store="store" :path="mod.cover" />
    </div>
    <div v-else class="cover none" aria-hidden="true">
      <ModImage v-if="mod.icon" :store="store" :path="mod.icon" />
      <Puzzle v-else />
    </div>
    <ModIcon :store="store" :path="mod.icon" />
    <div class="txt">
      <div class="mtop">
        <h3>
          <template v-if="orphan">{{ mod.name }}</template>
          <button
            v-else
            type="button"
            class="name"
            :data-k="'nm:' + mod.id"
            @click="store.openPage(mod.id)"
          >
            {{ mod.name }}
          </button>
        </h3>
        <StatePill
          v-if="mod.state !== 'notInstalled'"
          :store="store"
          :state="mod.state"
        />
      </div>
      <p>{{ localized(store.lang, mod.summary) }}</p>
      <span class="meta">{{ versionLine(store, mod) }}</span>
      <GameChanged v-if="mod.gameChanged" :store="store" />
      <ModActions :store="store" :mod="mod" :orphan="orphan" />
    </div>
  </article>
</template>
