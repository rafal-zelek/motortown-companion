<script setup lang="ts">
import { TriangleAlert } from "@lucide/vue";
import type { Dialog, ModsStore } from "./store";
defineProps<{ store: ModsStore; dialog: Extract<Dialog, { type: "add" }> }>();
const messages = {
  invalid: "add.e.invalid",
  notFound: "add.e.notFound",
  serverOnly: "add.e.server",
  badCatalog: "add.e.badcatalog",
  newerCatalog: "add.e.newer",
  duplicate: "add.e.dup",
  offline: "add.e.offline",
} as const;
</script>
<template>
  <section class="dlg" role="dialog" aria-modal="true" aria-labelledby="mt-dt">
    <h2 id="mt-dt" tabindex="-1" data-k="dt">{{ store.t("add.title") }}</h2>
    <form id="mt-add" novalidate @submit.prevent="store.add()">
      <label class="fld">
        <span>{{ store.t("add.label") }}</span>
        <input
          v-model="dialog.url"
          data-k="url"
          placeholder="github.com/author/repository"
          autocomplete="off"
          spellcheck="false"
          inputmode="url"
          :readonly="dialog.busy"
          :aria-invalid="!!dialog.error"
          aria-describedby="mt-am"
        />
      </label>
      <div id="mt-am">
        <div v-if="dialog.busy" class="busy" role="status">
          <span class="spin" aria-hidden="true" />{{
            store.t("add.loading", { repo: dialog.slug })
          }}
        </div>
        <div v-else-if="dialog.error" class="err" role="alert">
          <TriangleAlert aria-hidden="true" />
          <span>{{
            store.t(messages[dialog.error], {
              repo: "github.com/" + dialog.slug,
            })
          }}</span>
        </div>
        <small v-else>{{ store.t("add.hint") }}</small>
      </div>
    </form>
    <div class="acts">
      <button type="button" data-k="cancel" @click="store.close()">
        {{ store.t("act.cancel") }}
      </button>
      <button
        type="submit"
        form="mt-add"
        class="primary"
        data-k="addgo"
        :disabled="dialog.busy"
      >
        {{ store.t(dialog.error === "offline" ? "act.retry" : "add.go") }}
      </button>
    </div>
  </section>
</template>
