<script setup lang="ts">
import { computed } from "vue";
import { ChevronLeft, ChevronRight, X } from "@lucide/vue";
import { localized } from "./i18n";
import ModImage from "./ModImage.vue";
import type { ModsStore } from "./store";
const props = defineProps<{ store: ModsStore }>();
const shots = computed(() => props.store.state.details?.screenshots ?? []);
const shot = computed(() => shots.value[props.store.state.shot]);
const caption = computed(() =>
  shot.value ? localized(props.store.lang, shot.value.caption) : "",
);
</script>
<template>
  <section
    class="dlg view"
    role="dialog"
    aria-modal="true"
    :aria-label="store.t('pg.shots')"
  >
    <ModImage v-if="shot" :store="store" :path="shot.image" :alt="caption" />
    <div>
      <button
        type="button"
        class="sq"
        data-k="zp"
        :aria-label="store.t('pg.prev')"
        @click="store.step(-1)"
      >
        <ChevronLeft aria-hidden="true" />
      </button>
      <p aria-live="polite">
        {{
          shot
            ? store.t("pg.shot", {
                n: store.state.shot + 1,
                m: shots.length,
                cap: caption,
              })
            : ""
        }}
      </p>
      <button
        type="button"
        class="sq"
        data-k="zn"
        :aria-label="store.t('pg.next')"
        @click="store.step(1)"
      >
        <ChevronRight aria-hidden="true" />
      </button>
      <button
        type="button"
        class="sq"
        data-k="zc"
        :aria-label="store.t('act.close')"
        @click="store.close()"
      >
        <X aria-hidden="true" />
      </button>
    </div>
  </section>
</template>
