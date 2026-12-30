<script setup lang="ts">
import { computed } from "vue";
import {
  ArrowDownToLine,
  Check,
  ExternalLink,
  FolderOpen,
  Gamepad2,
  RefreshCw,
  ShieldQuestion,
  ShieldX,
  TriangleAlert,
  WifiOff,
  Wrench,
  X,
} from "@lucide/vue";
import DialogFrame from "./DialogFrame.vue";
import ExtLink from "./ExtLink.vue";
import {
  blockerButtons,
  isHard,
  needsConsent,
  steps,
  type ButtonId,
} from "./flow";
import { formatBuild, megabytes } from "./i18n";
import ModIcon from "./ModIcon.vue";
import type { Dialog, ModsStore } from "./store";
const props = defineProps<{
  store: ModsStore;
  dialog: Extract<Dialog, { type: "operation" }>;
}>();
const op = computed(() => props.dialog.op);
const mod = computed(() => op.value.mods[0]);
const blocker = computed(() =>
  op.value.state === "blocked" ? op.value.blocker : undefined,
);
const failed = computed(() => op.value.state === "failed");
const hard = computed(() => !!blocker.value && isHard(blocker.value.kind));
const params = computed(() => {
  const b = blocker.value;
  return {
    name: op.value.mods.map((m) => m.name).join(", "),
    v: mod.value?.version ?? "",
    b: b?.kind === "unknownBuild" ? formatBuild(b.testedBuilds[0] ?? "") : "",
    n: b?.kind === "flagged" ? b.flagged : 0,
    m: b?.kind === "flagged" ? b.total : 0,
  };
});
const t = (key: Parameters<ModsStore["t"]>[0]) =>
  props.store.t(key, params.value);
const current = computed(() => steps[op.value.action].indexOf(op.value.step));
function stepClass(i: number) {
  if (op.value.state === "done" || i < current.value) return "done";
  if (i > current.value) return "";
  if (op.value.state === "running") return "run";
  return hard.value || failed.value ? "stop bad" : "stop";
}
const percent = computed(() => {
  const p = op.value.progress;
  return p?.total ? Math.min(100, Math.round((p.received / p.total) * 100)) : 0;
});
const gameClosed = computed(
  () => blocker.value?.kind === "gameRunning" && !blocker.value.running,
);
/** An update that stops before writing leaves the old version in place. */
const keep = computed(() => {
  const kind = blocker.value?.kind;
  return op.value.action === "update" &&
    mod.value?.installedVersion &&
    kind &&
    !["gameRunning", "foreignLoader", "interrupted"].includes(kind)
    ? props.store.t("bl.keep", { v: mod.value.installedVersion })
    : "";
});
const box = computed(() => {
  const b = blocker.value;
  if (!b) return;
  if (gameClosed.value)
    return {
      tone: "ok",
      icon: Check,
      title: t("bl.closed.h"),
      text: t("bl.closed.p"),
    };
  const [icon, prefix] = {
    gameRunning: [Gamepad2, "bl.game"],
    foreignLoader: [FolderOpen, "bl.loader"],
    unknownBuild: [TriangleAlert, "bl.build"],
    offline: [WifiOff, "bl.offline"],
    downloadFailed: [ArrowDownToLine, "bl.download"],
    attestationMissing: [ShieldX, "bl.attMissing"],
    attestationInvalid: [ShieldX, "bl.attInvalid"],
    catalogMismatch: [ShieldX, "bl.mismatch"],
    releaseReplaced: [ShieldX, "bl.replaced"],
    flagged: [TriangleAlert, "bl.vt"],
    unscanned: [ShieldQuestion, "bl.noscan"],
    interrupted: [Wrench, "bl.interrupted"],
  }[b.kind] as [typeof Check, "bl.game"];
  return {
    tone: hard.value ? "bad" : "",
    icon,
    title: t(`${prefix}.h`),
    text: t(`${prefix}.p`),
  };
});
const buttons = computed(() => {
  if (op.value.state === "running") return [{ id: "cancel" as ButtonId }];
  if (op.value.state === "done")
    return [{ id: "done" as ButtonId, primary: true }];
  if (failed.value)
    return [
      ...(op.value.error?.paths.length ? [{ id: "folder" as ButtonId }] : []),
      { id: "close" as ButtonId, primary: true },
    ];
  const b = blocker.value;
  return b ? blockerButtons(b.kind, !gameClosed.value) : [];
});
const looks = {
  cancel: ["act.cancel"],
  close: ["act.close"],
  recheck: ["act.recheck", RefreshCw],
  continue: ["act.continue"],
  folder: ["act.folder", FolderOpen],
  retry: ["act.retry", RefreshCw],
  anyway: ["act.anyway"],
  github: ["act.github", ExternalLink],
  repair: ["act.repair", Wrench],
  done: ["act.done"],
} as const;
function disabled(id: ButtonId) {
  if (id === "cancel") return !op.value.cancellable;
  if (id === "anyway")
    return (
      props.dialog.sending ||
      (needsConsent(blocker.value!.kind) && !props.dialog.consent)
    );
  if (["recheck", "continue", "retry"].includes(id))
    return props.dialog.sending;
  return false;
}
function press(id: ButtonId) {
  const b = blocker.value;
  if (id === "cancel" || id === "close" || id === "done") props.store.close();
  else if (id === "anyway") props.store.acceptRisk();
  else if (id === "folder") props.store.openFolder(op.value.id);
  else if (id === "github" && b && "releaseUrl" in b)
    props.store.openLink(b.releaseUrl);
  else if (id === "repair" && b?.kind === "interrupted")
    props.store.run("repair", b.modId);
  else void props.store.resume();
}
/** What is happening right now, one line per step. */
const now = computed(() => {
  const { step } = op.value;
  return step === "check" || step === "download" || step === "verify"
    ? t(`fl.now.${step}`)
    : t("fl.wait");
});
/** A long scanner list shows three names and how many are left. */
const detections = computed(() =>
  blocker.value?.kind === "flagged" ? blocker.value.detections : [],
);
</script>
<template>
  <DialogFrame :title="t(`fl.${op.action}`)">
    <template #icon>
      <ModIcon :store="store" :path="mod?.icon ?? null" />
    </template>
    <ol class="steps">
      <li
        v-for="(step, i) in steps[op.action]"
        :key="step"
        :class="[
          stepClass(i),
          { dl: step === 'download' && stepClass(i) === 'run' && op.progress },
        ]"
        :aria-current="
          stepClass(i) && stepClass(i) !== 'done' ? 'step' : undefined
        "
      >
        <span class="dot" aria-hidden="true">
          <Check v-if="stepClass(i) === 'done'" />
          <X v-else-if="stepClass(i) === 'stop bad'" />
          <TriangleAlert v-else-if="stepClass(i) === 'stop'" />
        </span>
        <span>{{ store.t(`fl.s.${step}`) }}</span>
        <template
          v-if="step === 'download' && stepClass(i) === 'run' && op.progress"
        >
          <small class="mb">{{
            store.t("fl.pct", {
              a: megabytes(store.lang, op.progress.received),
              b: megabytes(store.lang, op.progress.total),
            })
          }}</small>
          <div
            class="prog"
            role="progressbar"
            :aria-label="store.t('fl.s.download')"
            :aria-valuenow="percent"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <i :style="{ width: percent + '%' }" />
          </div>
        </template>
      </li>
    </ol>
    <small v-if="op.state === 'running'" class="wait" role="status">{{
      now
    }}</small>
    <div v-else-if="op.state === 'done'" class="box ok" role="status">
      <h3>
        <Check aria-hidden="true" /><span>{{ t(`fl.ok.${op.action}`) }}</span>
      </h3>
    </div>
    <div v-else-if="failed" class="box bad" role="alert">
      <h3>
        <TriangleAlert aria-hidden="true" />
        <span>{{
          t(
            op.error?.reason === "modifiedFiles"
              ? "bl.changed.h"
              : "bl.failed.h",
          )
        }}</span>
      </h3>
      <p v-if="op.error?.reason === 'modifiedFiles'">{{ t("bl.changed.p") }}</p>
      <p v-else>{{ op.error?.message || t("err.generic") }}</p>
      <code v-for="path in op.error?.paths" :key="path">{{ path }}</code>
    </div>
    <template v-else-if="box && blocker">
      <div
        :key="blocker.kind + gameClosed"
        class="box"
        :class="box.tone"
        :role="box.tone === 'ok' ? 'status' : 'alert'"
      >
        <h3>
          <component :is="box.icon" aria-hidden="true" /><span>{{
            box.title
          }}</span>
        </h3>
        <ul v-if="detections.length">
          <li v-for="d in detections.slice(0, 3)" :key="d.engine">
            <b>{{ d.engine }}</b> · {{ d.name }}
          </li>
          <li v-if="detections.length > 3">
            {{ store.t("bl.vt.more", { n: detections.length - 3 }) }}
          </li>
        </ul>
        <p>{{ box.text }}</p>
        <template v-if="blocker.kind === 'foreignLoader'">
          <code v-for="path in blocker.paths" :key="path">{{ path }}</code>
        </template>
        <ExtLink
          v-if="blocker.kind === 'flagged'"
          :store="store"
          :url="blocker.reportUrl"
          k="vt"
        >
          {{ t("act.report") }}
        </ExtLink>
        <ExtLink
          v-if="blocker.kind === 'unscanned'"
          :store="store"
          :url="'https://github.com/' + mod.repo"
          k="gh"
        >
          {{ t("act.github") }}
        </ExtLink>
        <p v-if="keep">
          <b>{{ keep }}</b>
        </p>
      </div>
      <label v-if="needsConsent(blocker.kind)" class="chk">
        <input v-model="dialog.consent" type="checkbox" data-k="acc" />
        <span>{{
          t(blocker.kind === "flagged" ? "bl.vt.accept" : "bl.noscan.accept")
        }}</span>
      </label>
    </template>
    <template #actions>
      <button
        v-for="button in buttons"
        :key="button.id"
        type="button"
        :class="{ primary: 'primary' in button && button.primary }"
        :data-k="button.id"
        :role="button.id === 'github' ? 'link' : undefined"
        :disabled="disabled(button.id)"
        @click="press(button.id)"
      >
        <component
          :is="looks[button.id][1]"
          v-if="looks[button.id][1]"
          aria-hidden="true"
        />
        {{ store.t(looks[button.id][0]) }}
      </button>
    </template>
  </DialogFrame>
</template>
