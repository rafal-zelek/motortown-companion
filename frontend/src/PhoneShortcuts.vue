<script setup lang="ts">
import { ref, onMounted, onUnmounted } from "vue";
const { send } = defineProps<{ send: (command: string) => void }>();
const recording = ref<"" | "pad" | "key" | "wheel">("");
const keys = [
  "↑",
  "↓",
  "←",
  "→",
  "Start",
  "View",
  "L3",
  "R3",
  "LB",
  "RB",
  "LT",
  "RT",
  "A",
  "B",
  "X",
  "Y",
];
function padName(mask: number) {
  return keys
    .filter((_, i) => mask & (1 << i))
    .sort((a, b) => Number(keys.indexOf(a) < 4) - Number(keys.indexOf(b) < 4))
    .join(" + ");
}
function keyName(key: number, mods: number) {
  return [
    ...["Alt", "Ctrl", "Shift"].filter((_, i) => mods & (1 << i)),
    key >= 112 ? "F" + (key - 111) : String.fromCharCode(key),
  ].join(" + ");
}
const actions = ["Open", "Hide"] as const;
type Action = (typeof actions)[number];
const devices = { pad: "Controller", key: "Keyboard", wheel: "Wheel" } as const;
const editing = ref<Action>("Open");
type Binding = {
  Pad: number;
  Key: number;
  Mods: number;
  Wheel?: { Button: number };
};
const bindings = ref<Partial<Record<Action, Binding>>>({});
function label(action: Action, device: keyof typeof devices) {
  if (editing.value === action && recording.value === device)
    return "Listening…";
  const b = bindings.value[action];
  if (!b) return "…";
  if (device === "pad") return padName(b.Pad);
  if (device === "key") return keyName(b.Key, b.Mods);
  return b.Wheel?.Button ? "Button " + b.Wheel.Button : "Not set";
}
const hint = ref("Hold controller shortcuts for 0.5 s.");
function begin(action: Action, type: keyof typeof devices) {
  editing.value = action;
  recording.value = type;
  hint.value =
    type === "wheel"
      ? "Press a wheel button."
      : type === "pad"
        ? "Hold buttons together, then release."
        : "Press a function key or Ctrl / Alt + letter or digit.";
  send((action === "Open" ? "record:" : "hide:") + type);
}
function cancel() {
  if (recording.value) send("record:cancel");
  recording.value = "";
}
function keydown(e: KeyboardEvent) {
  if (!recording.value) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.key === "Escape") {
    cancel();
    hint.value = "Cancelled";
    return;
  }
  if (recording.value !== "key" || e.repeat || e.metaKey) return;
  const fn = /^F([1-9]|1[01])$/.exec(e.code);
  const char = /^(?:Key|Digit)([A-Z0-9])$/.exec(e.code);
  const mods =
    Number(e.altKey) + Number(e.ctrlKey) * 2 + Number(e.shiftKey) * 4;
  if (!fn && (!char || !(mods & 3))) return;
  const vk = fn ? 111 + Number(fn[1]) : char![1].charCodeAt(0);
  if (e.altKey && vk === 115) return;
  send("key:" + mods + ":" + vk);
}
function update(event: Event) {
  const { Open, Hide, Message, Recording } = (event as CustomEvent).detail;
  bindings.value = { Open, Hide };
  if (Message) hint.value = Message;
  if (!Recording) recording.value = "";
}
onMounted(() => {
  window.addEventListener("keydown", keydown, true);
  window.addEventListener("mt-bindings", update);
  send("bindings");
});
onUnmounted(() => {
  cancel();
  window.removeEventListener("keydown", keydown, true);
  window.removeEventListener("mt-bindings", update);
});
</script>
<template>
  <section class="shortcuts">
    <h2>Overlay shortcuts</h2>
    <template v-for="action in actions" :key="action">
      <b>{{ action === "Open" ? "Show or expand overlay" : "Hide overlay" }}</b>
      <button
        v-for="(name, device) in devices"
        :key="device"
        @click="begin(action, device)"
      >
        {{ name }}<strong>{{ label(action, device) }}</strong>
      </button>
    </template>
    <small aria-live="polite">{{ hint }}</small>
    <button v-if="recording" @click="cancel">Cancel</button>
    <button v-else @click="send('defaults')">Restore defaults</button>
  </section>
</template>
<style scoped>
.shortcuts {
  display: grid;
  gap: 7px;
  padding-bottom: 14px;
}
button {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  font-size: 14px;
  gap: 4px;
  padding: 10px;
  border-radius: 12px;
}
b {
  margin-top: 5px;
}
strong {
  font-variant-numeric: tabular-nums;
}
</style>
