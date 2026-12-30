<script setup lang="ts">
/** Dialogs and the toast, over the launcher home and the Mods screens alike. */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import { ClipboardList, Info, ShieldQuestion, Trash2 } from "@lucide/vue";
import AddDialog from "./AddDialog.vue";
import DialogFrame from "./DialogFrame.vue";
import OperationDialog from "./OperationDialog.vue";
import type { ModsStore } from "./store";
import ZoomDialog from "./ZoomDialog.vue";
import "./mods.css";
const props = defineProps<{ store: ModsStore }>();
const dialog = computed(() => props.store.state.dialog);
const installed = computed(() =>
  dialog.value?.type === "removeRepo"
    ? dialog.value.repo.mods.filter((m) => m.installedVersion)
    : [],
);
const layer = ref<HTMLElement>();
const root = ref<HTMLElement>();
let opener = "";

// Before the screen turns inert (and drops focus), note what opened the dialog.
watch(
  () => dialog.value?.type,
  (type, previous) => {
    if (type && !previous)
      opener = (document.activeElement as HTMLElement | null)?.dataset?.k ?? "";
  },
  { flush: "sync" },
);

const find = (from: ParentNode, k: string) =>
  k
    ? from.querySelector<HTMLElement>(
        `[data-k="${CSS.escape(k)}"]:not(:disabled)`,
      )
    : null;

function focusDialog() {
  const el = layer.value;
  if (!el) return;
  const type = dialog.value?.type;
  const first = type === "add" ? "url" : type === "zoom" ? "zn" : "dt";
  find(el, first)?.focus();
}
watch(
  () => dialog.value?.type,
  async (type, previous) => {
    await nextTick();
    if (type) return focusDialog();
    if (!previous) return;
    // The launcher is the parent of the layer: look for the opener there.
    const app = root.value?.parentElement ?? document.body;
    (
      find(app, opener) ??
      find(app, "title") ??
      app.querySelector("button")
    )?.focus();
  },
  { immediate: true },
);
// Buttons are replaced as an operation moves on; keep the focus inside.
watch(
  () => {
    const d = dialog.value;
    if (d?.type !== "operation") return "";
    const b = d.op.blocker;
    return (
      d.op.state +
      b?.kind +
      (b?.kind === "gameRunning" && b.running) +
      d.op.cancellable
    );
  },
  async () => {
    await nextTick();
    const el = layer.value;
    if (el && !el.contains(document.activeElement)) focusDialog();
  },
);

function keydown(event: KeyboardEvent) {
  const el = layer.value;
  if (!el || !dialog.value) return;
  if (event.key === "Escape") {
    event.preventDefault();
    props.store.close();
  } else if (
    dialog.value.type === "zoom" &&
    /^Arrow(Left|Right)$/.test(event.key)
  ) {
    event.preventDefault();
    props.store.step(event.key === "ArrowLeft" ? -1 : 1);
  } else if (event.key === "Tab") {
    const items = [
      ...el.querySelectorAll<HTMLElement>(
        "button:not(:disabled),input,summary,.dbody[tabindex]",
      ),
    ];
    if (!items.length) return event.preventDefault();
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (event.shiftKey && i <= 0) {
      event.preventDefault();
      items[items.length - 1].focus();
    } else if (!event.shiftKey && (i < 0 || i === items.length - 1)) {
      event.preventDefault();
      items[0].focus();
    }
  }
}
onMounted(() => window.addEventListener("keydown", keydown));
onBeforeUnmount(() => window.removeEventListener("keydown", keydown));
</script>
<template>
  <div ref="root" hidden />
  <div v-if="dialog" ref="layer" class="mt layer" :lang="store.lang">
    <div class="pad">
      <AddDialog v-if="dialog.type === 'add'" :store="store" :dialog="dialog" />
      <OperationDialog
        v-else-if="dialog.type === 'operation'"
        :store="store"
        :dialog="dialog"
      />
      <ZoomDialog v-else-if="dialog.type === 'zoom'" :store="store" />
      <DialogFrame
        v-else-if="dialog.type === 'notice'"
        key="notice"
        :title="store.t('nt.title')"
      >
        <ul class="pts">
          <li>
            <Info aria-hidden="true" /><span>{{ store.t("nt.p1") }}</span>
          </li>
          <li>
            <ClipboardList aria-hidden="true" /><span>{{
              store.t("nt.p2")
            }}</span>
          </li>
          <li>
            <ShieldQuestion aria-hidden="true" /><span>{{
              store.t("nt.p3")
            }}</span>
          </li>
        </ul>
        <small v-if="dialog.next">{{ store.t("nt.once") }}</small>
        <template #actions>
          <template v-if="dialog.next">
            <button type="button" data-k="no" @click="store.close()">
              {{ store.t("nt.no") }}
            </button>
            <button
              type="button"
              class="primary"
              data-k="yes"
              @click="store.acceptNotice()"
            >
              {{ store.t("nt.ok") }}
            </button>
          </template>
          <button
            v-else
            type="button"
            class="primary"
            data-k="no"
            @click="store.close()"
          >
            {{ store.t("act.close") }}
          </button>
        </template>
      </DialogFrame>
      <DialogFrame
        v-else-if="dialog.type === 'removeMod'"
        key="removeMod"
        :title="store.t('rm.mod.h', { name: dialog.mod.name })"
      >
        <p>{{ store.t("rm.mod.p") }}</p>
        <template #actions>
          <button type="button" data-k="cancel" @click="store.close()">
            {{ store.t("act.cancel") }}
          </button>
          <button
            type="button"
            class="danger solid"
            data-k="rmgo"
            @click="store.run('remove', dialog.mod.id)"
          >
            <Trash2 aria-hidden="true" />{{ store.t("act.remove") }}
          </button>
        </template>
      </DialogFrame>
      <DialogFrame
        v-else-if="dialog.type === 'removeRepo'"
        key="removeRepo"
        :title="store.t('rm.repo.h', { name: dialog.repo.name })"
      >
        <p>{{ store.t(installed.length ? "rm.repo.p" : "rm.repo.p0") }}</p>
        <label v-if="installed.length" class="chk">
          <input v-model="dialog.also" type="checkbox" data-k="also" />
          <span>{{
            store.t("rm.repo.also", {
              names: installed.map((m) => m.name).join(", "),
            })
          }}</span>
        </label>
        <template #actions>
          <button type="button" data-k="cancel" @click="store.close()">
            {{ store.t("act.cancel") }}
          </button>
          <button
            type="button"
            class="danger solid"
            data-k="rmgo"
            @click="store.removeRepository()"
          >
            <Trash2 aria-hidden="true" />{{ store.t("rm.repo.go") }}
          </button>
        </template>
      </DialogFrame>
    </div>
  </div>
  <div class="mt toast" role="status" :lang="store.lang">
    {{ store.state.toast }}
  </div>
</template>
