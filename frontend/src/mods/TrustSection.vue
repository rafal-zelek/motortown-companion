<script setup lang="ts">
import { computed } from "vue";
import {
  ScanSearch,
  ShieldCheck,
  ShieldQuestion,
  ShieldX,
  TriangleAlert,
  WifiOff,
} from "@lucide/vue";
import type { ModDetails } from "./api";
import ExtLink from "./ExtLink.vue";
import type { ModsStore } from "./store";
const props = defineProps<{ store: ModsStore; mod: ModDetails }>();
const provenance = computed(() => props.mod.provenance);
/** Why the file is refused, if it is: heading of the red line. */
const bad = computed(() => {
  const kind = props.mod.block?.kind;
  if (kind === "catalogMismatch") return "bl.mismatch.h";
  if (kind === "releaseReplaced") return "bl.replaced.h";
  return provenance.value.status === "rejected" ? "tr.att.bad" : undefined;
});
const scan = computed(() => {
  const vt = provenance.value.virusTotal;
  if (!vt) return;
  const t = props.store.t;
  const n = { n: vt.flagged, m: vt.total, d: vt.date ?? "" };
  if (vt.status === "none")
    return {
      tone: "warn",
      icon: ShieldQuestion,
      title: t("tr.vt.none"),
      text: t("tr.vt.none.p"),
    };
  return vt.status === "flagged"
    ? {
        tone: "warn",
        icon: TriangleAlert,
        title: t("tr.vt.found", n),
        text: t("tr.vt.found.p", n),
        url: vt.url,
      }
    : {
        tone: "ok",
        icon: ScanSearch,
        title: t("tr.vt.clean", n),
        text: t("tr.vt.clean.p", n),
        url: vt.url,
      };
});
</script>
<template>
  <section>
    <h2>{{ store.t("tr.title") }}</h2>
    <div
      v-if="
        provenance.status === 'offline' || provenance.status === 'notChecked'
      "
      class="fact"
    >
      <component
        :is="provenance.status === 'offline' ? WifiOff : ScanSearch"
        aria-hidden="true"
      />
      <p>
        {{
          store.t(provenance.status === "offline" ? "tr.offline" : "tr.later")
        }}
      </p>
    </div>
    <template v-else>
      <div class="fact" :class="bad ? 'bad' : 'ok'">
        <component :is="bad ? ShieldX : ShieldCheck" aria-hidden="true" />
        <b>{{
          bad
            ? store.t(bad)
            : store.t("tr.att.ok", { repo: "github.com/" + mod.repo })
        }}</b>
        <p>{{ store.t(bad ? "tr.att.bad.p" : "tr.att.ok.p") }}</p>
      </div>
      <div v-if="scan" class="fact" :class="scan.tone">
        <component :is="scan.icon" aria-hidden="true" />
        <b>{{ scan.title }}</b>
        <p>{{ scan.text }}</p>
        <p v-if="provenance.accepted">
          <b>{{ store.t("tr.vt.accepted", { v: mod.version }) }}</b>
        </p>
        <ExtLink v-if="scan.url" :store="store" :url="scan.url" k="vt">{{
          store.t("act.report")
        }}</ExtLink>
      </div>
      <details v-if="provenance.technical">
        <summary>{{ store.t("tr.tech") }}</summary>
        <dl>
          <dt>ID</dt>
          <dd>{{ provenance.technical.id }}</dd>
          <dt>Tag</dt>
          <dd>{{ provenance.technical.tag }}</dd>
          <dt>SHA-256</dt>
          <dd>{{ provenance.technical.sha256 }}</dd>
          <dt>Commit</dt>
          <dd>{{ provenance.technical.commit }}</dd>
        </dl>
      </details>
    </template>
  </section>
</template>
