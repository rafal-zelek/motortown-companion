<script setup lang="ts">
/** The "Mods" row of the status card. The mods themselves are Federation's page. */
import { computed } from "vue";
import { ArrowDownToLine, Puzzle, TriangleAlert, Wrench } from "@lucide/vue";
import { detectLang, homeRow, texts, type ModsOverview } from "./home-mods";
const { overview, failed, token } = defineProps<{
  overview?: ModsOverview;
  failed: boolean;
  token: string;
}>();
const lang = detectLang(navigator.languages);
const t = texts[lang];
const row = computed(() => homeRow(lang, overview, failed));
const open = (request = "") => location.assign(`/mods/#${token}${request}`);
</script>
<template>
  <div :lang="lang">
    <div class="row">
      <Puzzle :size="17" />{{ t.mods }}
      <span class="status" :class="row.tone" role="status">{{
        row.status
      }}</span>
    </div>
    <div class="homemods">
      <p><TriangleAlert v-if="row.warn" :size="14" />{{ row.hint }}</p>
      <button
        v-if="row.action"
        class="primary"
        :aria-label="t[row.action.do] + ': ' + row.action.name"
        @click="open(`&${row.action.do}=${encodeURIComponent(row.action.id)}`)"
      >
        <component
          :is="row.action.do === 'repair' ? Wrench : ArrowDownToLine"
          :size="16"
        />{{ t[row.action.do] }}
      </button>
      <button :class="{ primary: row.tone === 'new' }" @click="open()">
        {{ t.open }}
      </button>
    </div>
  </div>
</template>
<style>
.status.warn {
  color: #7a4a00;
}
.status.warn::before {
  background: #e39a1c;
}
.status.new {
  color: #4d2ec5;
}
.status.new::before {
  background: #6140d5;
}
.homemods {
  border-top: 1px solid #e6e9f2;
  margin-top: 6px;
  padding-top: 12px;
  display: flex;
  gap: 12px;
  align-items: center;
  flex-wrap: wrap;
}
.homemods p {
  flex: 1 1 180px;
  margin: 0;
  white-space: normal;
  text-wrap: pretty;
  font-size: 12px;
  color: #58657a;
}
.homemods p svg {
  vertical-align: -2px;
  margin-right: 6px;
  color: #a96500;
}
</style>
