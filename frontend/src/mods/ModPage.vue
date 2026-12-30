<script setup lang="ts">
import { computed } from "vue";
import {
  ArrowLeft,
  Check,
  Info,
  Maximize2,
  Package,
  Puzzle,
} from "@lucide/vue";
import ExtLink from "./ExtLink.vue";
import GameChanged from "./GameChanged.vue";
import { ownHomepage } from "./homepage";
import { formatBuild, localized } from "./i18n";
import MarkdownText from "./MarkdownText";
import ModActions from "./ModActions.vue";
import ModIcon from "./ModIcon.vue";
import ModImage from "./ModImage.vue";
import StatePill from "./StatePill.vue";
import type { ModsStore } from "./store";
import TrustSection from "./TrustSection.vue";
import { versionLine } from "./version-line";
const props = defineProps<{ store: ModsStore }>();
// The summary is refreshed more often than the details, so state comes from it.
const summary = computed(() => props.store.find(props.store.state.pageId));
const details = computed(() => props.store.state.details);
const shot = computed(() => details.value?.screenshots[props.store.state.shot]);
const build = computed(() => props.store.state.overview?.game.build ?? "");
const tested = computed(
  () => !!details.value?.testedBuilds.includes(build.value),
);
const homepage = computed(() =>
  details.value ? ownHomepage(details.value.homepage, details.value.repo) : "",
);
const caption = (i: number) =>
  localized(props.store.lang, details.value!.screenshots[i].caption);
</script>
<template>
  <main class="wide">
    <header>
      <button type="button" data-k="back" @click="store.openMods()">
        <ArrowLeft aria-hidden="true" />{{ store.t("mods.back") }}
      </button>
    </header>
    <template v-if="summary">
      <section class="hero">
        <ModIcon :store="store" :path="summary.icon" />
        <div>
          <h1 tabindex="-1" data-k="title">{{ summary.name }}</h1>
          <ExtLink :store="store" :url="'https://github.com/' + summary.repo">{{
            store.t("mod.by", { repo: "github.com/" + summary.repo })
          }}</ExtLink>
          <div class="mtop">
            <StatePill :store="store" :state="summary.state" />
            <small>{{ versionLine(store, summary) }}</small>
          </div>
          <GameChanged v-if="summary.gameChanged" :store="store" />
        </div>
        <ModActions :store="store" :mod="summary" page />
      </section>
      <p v-if="!details" role="status">{{ store.t("mods.loading") }}</p>
      <div v-else class="cols">
        <div>
          <section v-if="shot" class="shots" :aria-label="store.t('pg.shots')">
            <button
              type="button"
              class="big"
              data-k="big"
              :aria-label="
                store.t('pg.enlarge') + ': ' + caption(store.state.shot)
              "
              @click="store.state.dialog = { type: 'zoom' }"
            >
              <ModImage
                :store="store"
                :path="shot.image"
                :alt="caption(store.state.shot)"
              />
              <span class="zoom" aria-hidden="true"
                ><Maximize2 />{{ store.t("pg.enlarge") }}</span
              >
            </button>
            <p class="cap" aria-live="polite">
              {{ caption(store.state.shot) }}
            </p>
            <div v-if="details.screenshots.length > 1" class="thumbs">
              <button
                v-for="(item, i) in details.screenshots"
                :key="item.image"
                type="button"
                :data-k="'th' + i"
                :aria-pressed="i === store.state.shot"
                :aria-label="
                  store.t('pg.shot', {
                    n: i + 1,
                    m: details.screenshots.length,
                    cap: caption(i),
                  })
                "
                @click="store.state.shot = i"
              >
                <ModImage :store="store" :path="item.image" />
              </button>
            </div>
          </section>
          <section>
            <h2>{{ store.t("pg.about") }}</h2>
            <div class="prose">
              <MarkdownText
                :source="localized(store.lang, details.description)"
              />
            </div>
            <template v-if="localized(store.lang, details.changes).length">
              <h3 class="sub">{{ store.t("pg.changes") }}</h3>
              <ul class="dots">
                <li
                  v-for="change in localized(store.lang, details.changes)"
                  :key="change"
                >
                  {{ change }}
                </li>
              </ul>
            </template>
            <p v-if="homepage" class="homepage">
              <ExtLink :store="store" :url="homepage" k="hp">{{
                store.t("pg.homepage")
              }}</ExtLink>
            </p>
            <small class="author">{{ store.t("pg.author") }}</small>
          </section>
        </div>
        <div>
          <TrustSection :store="store" :mod="details" />
          <section>
            <h2>{{ store.t("pg.rights") }}</h2>
            <div class="fact">
              <Info aria-hidden="true" />
              <p>{{ store.t("pg.rights.full") }}</p>
            </div>
            <div v-if="details.nativeCode !== null" class="fact">
              <Package aria-hidden="true" />
              <p>
                {{
                  store.t(
                    details.nativeCode ? "pg.rights.native" : "pg.rights.lua",
                  )
                }}
              </p>
            </div>
            <div class="fact">
              <Puzzle aria-hidden="true" />
              <p>{{ store.t("pg.rights.loader") }}</p>
            </div>
          </section>
          <section>
            <h2>{{ store.t("pg.builds") }}</h2>
            <div class="chips">
              <span
                v-for="b in details.testedBuilds"
                :key="b"
                class="pill"
                :class="{ ok: b === build }"
              >
                <Check v-if="b === build" aria-hidden="true" />{{
                  formatBuild(b)
                }}
              </span>
            </div>
            <p class="build">
              {{
                tested
                  ? store.t("pg.build.yes", { b: formatBuild(build) })
                  : store.t("pg.build.no")
              }}
            </p>
          </section>
          <section>
            <h2>{{ store.t("pg.history") }}</h2>
            <div
              v-for="(release, i) in details.versions"
              :key="release.version"
              class="ver"
            >
              <div>
                <h3>{{ release.version }}</h3>
                <span v-if="!i" class="pill new">{{
                  store.t("pg.latest")
                }}</span>
                <span
                  v-if="release.version === summary.installedVersion"
                  class="pill ok"
                  >{{ store.t("pg.yours") }}</span
                >
                <small v-if="release.date" class="end">{{
                  release.date
                }}</small>
              </div>
              <ul v-if="release.notes.length" class="dots">
                <li v-for="note in release.notes" :key="note">
                  <MarkdownText :source="note" line />
                </li>
              </ul>
            </div>
          </section>
        </div>
      </div>
    </template>
  </main>
</template>
