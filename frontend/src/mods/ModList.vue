<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import {
  ArrowLeft,
  Package,
  Plus,
  Puzzle,
  RefreshCw,
  WifiOff,
  Wrench,
} from "@lucide/vue";
import { ago } from "./i18n";
import ModCard from "./ModCard.vue";
import RepoCard from "./RepoCard.vue";
import SkeletonCard from "./SkeletonCard.vue";
import type { ModsStore } from "./store";
const props = defineProps<{ store: ModsStore }>();
const overview = computed(() => props.store.state.overview);
const broken = computed(() =>
  props.store.allMods.value.find((m) => m.state === "needsRepair"),
);
const when = computed(() =>
  overview.value?.checkedAt
    ? ago(props.store.lang, overview.value.checkedAt)
    : "",
);
const title = ref<HTMLElement>();
// The empty state's button disappears with it: don't leave the keyboard nowhere.
async function restore() {
  await props.store.restore();
  await nextTick();
  if (document.activeElement === document.body) title.value?.focus();
}
const checking = computed(
  () => props.store.state.checking || !!overview.value?.checking,
);
</script>
<template>
  <main class="wide">
    <header>
      <button type="button" data-k="back" @click="store.openHome()">
        <ArrowLeft aria-hidden="true" />{{ store.t("mods.back") }}
      </button>
      <h1 ref="title" tabindex="-1" data-k="title">
        {{ store.t("mods.title") }}
      </h1>
      <button
        v-if="!overview || overview.repositories.length"
        type="button"
        class="end"
        data-k="add"
        :aria-label="store.t('mods.add')"
        @click="store.openAdd()"
      >
        <Plus aria-hidden="true" /><span class="addlbl">{{
          store.t("mods.add")
        }}</span>
      </button>
    </header>
    <p v-if="!overview && store.state.loadError" role="alert">
      {{ store.t("mods.loadError") }}
    </p>
    <template v-else-if="!overview">
      <div class="bar">
        <small role="status">{{ store.t("mods.checking") }}</small>
        <button type="button" class="quiet end spinning" disabled>
          <RefreshCw aria-hidden="true" />{{ store.t("mods.check") }}
        </button>
      </div>
      <SkeletonCard v-for="n in 2" :key="n" />
    </template>
    <template v-else>
      <div v-if="broken" class="note warn">
        <Wrench aria-hidden="true" />
        <div>
          <b>{{ store.t("mods.broken") }}</b>
          {{ store.t("mods.broken.p", { name: broken.name }) }}
          <div class="acts">
            <button
              type="button"
              class="primary"
              data-k="fix"
              @click="store.run('repair', broken.id)"
            >
              <Wrench aria-hidden="true" />{{ store.t("act.repair") }}
            </button>
          </div>
        </div>
      </div>
      <template v-if="overview.repositories.length">
        <div v-if="overview.offline" class="note">
          <WifiOff aria-hidden="true" />
          <div>
            {{ store.t("mods.offline", { when }) }}
            <div class="acts">
              <button
                type="button"
                data-k="chk"
                :aria-disabled="checking"
                @click="store.check()"
              >
                <RefreshCw aria-hidden="true" />{{ store.t("act.retry") }}
              </button>
            </div>
          </div>
        </div>
        <div v-else class="bar">
          <small role="status">{{
            checking
              ? store.t("mods.checking")
              : when && store.t("mods.checked", { when })
          }}</small>
          <button
            type="button"
            class="quiet end"
            :class="{ spinning: checking }"
            data-k="chk"
            :aria-disabled="checking"
            @click="store.check()"
          >
            <RefreshCw aria-hidden="true" />{{ store.t("mods.check") }}
          </button>
        </div>
        <RepoCard
          v-for="repo in overview.repositories"
          :key="repo.repo"
          :store="store"
          :repo="repo"
        />
      </template>
      <section v-else class="empty">
        <div class="art" aria-hidden="true"><Package /></div>
        <h2>{{ store.t("mods.empty.h") }}</h2>
        <p>{{ store.t("mods.empty.p") }}</p>
        <button
          type="button"
          class="primary"
          data-k="add"
          @click="store.openAdd()"
        >
          <Plus aria-hidden="true" />{{ store.t("mods.add") }}
        </button>
        <button type="button" class="link" data-k="restore" @click="restore">
          {{ store.t("mods.empty.restore") }}
        </button>
      </section>
      <section
        v-if="overview.orphans.length"
        class="repo solo"
        :aria-label="store.t('mods.orphans')"
      >
        <div class="rhead">
          <div>
            <h2>{{ store.t("mods.orphans") }}</h2>
            <small>{{ store.t("mods.orphan.note") }}</small>
          </div>
        </div>
        <div class="mods">
          <ModCard
            v-for="mod in overview.orphans"
            :key="mod.id"
            :store="store"
            :mod="mod"
            orphan
          />
        </div>
      </section>
      <section
        v-if="overview.repositories.length === 1 && !broken"
        class="more"
      >
        <Puzzle aria-hidden="true" />
        <div>
          <h3>{{ store.t("mods.more.h") }}</h3>
          <p>{{ store.t("mods.more.p") }}</p>
        </div>
      </section>
    </template>
    <div v-if="overview">
      <button
        type="button"
        class="link"
        data-k="abt"
        @click="store.state.dialog = { type: 'notice' }"
      >
        {{ store.t("mods.about") }}
      </button>
    </div>
  </main>
</template>
