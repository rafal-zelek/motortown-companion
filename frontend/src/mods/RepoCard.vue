<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from "vue";
import { Lock, Trash2 } from "@lucide/vue";
import type { Repository } from "./api";
import ExtLink from "./ExtLink.vue";
import ModCard from "./ModCard.vue";
import type { ModsStore } from "./store";
const props = defineProps<{ store: ModsStore; repo: Repository }>();
const el = ref<HTMLElement>();
async function reveal() {
  if (props.store.state.fresh !== props.repo.repo) return;
  await nextTick();
  el.value?.scrollIntoView({ block: "nearest" });
}
onMounted(reveal);
watch(() => props.store.state.fresh, reveal);
</script>
<template>
  <section
    ref="el"
    class="repo"
    :class="{
      solo: repo.mods.length === 1,
      fresh: store.state.fresh === repo.repo,
    }"
    :aria-label="repo.name"
    @animationend.self="store.state.fresh = ''"
  >
    <div class="rhead">
      <div>
        <h2>{{ repo.name }}</h2>
        <ExtLink :store="store" :url="'https://github.com/' + repo.repo"
          >github.com/{{ repo.repo }}</ExtLink
        >
      </div>
      <button
        type="button"
        class="quiet sq"
        :data-k="'rr:' + repo.repo"
        :aria-label="store.t('repo.remove', { name: repo.name })"
        :title="store.t('rm.repo.go')"
        @click="store.state.dialog = { type: 'removeRepo', repo, also: false }"
      >
        <Trash2 aria-hidden="true" />
      </button>
    </div>
    <div v-if="repo.gone" class="note warn">
      <Lock aria-hidden="true" />
      <div>{{ store.t("repo.gone") }}</div>
    </div>
    <div class="mods">
      <ModCard
        v-for="mod in repo.mods"
        :key="mod.id"
        :store="store"
        :mod="mod"
      />
    </div>
  </section>
</template>
