<script setup lang="ts">
import { X } from "@lucide/vue";
defineProps<{ message: string; error?: boolean }>();
defineEmits<{ dismiss: [] }>();
</script>
<template>
  <div class="toast" :class="{ error }" :role="error ? 'alert' : 'status'">
    <span>{{ message }}</span>
    <button v-if="error" aria-label="Dismiss" @click="$emit('dismiss')">
      <X :size="20" aria-hidden="true" />
    </button>
  </div>
</template>
<style scoped>
.toast {
  position: fixed;
  z-index: 4;
  top: 72px;
  left: 14px;
  width: min(365px, calc(100vw - 90px));
  min-height: 48px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 2px 2px 14px;
  border-radius: 14px;
  background: var(--card-bg);
  color: var(--card-text);
  border: 2px solid var(--card-accent);
  box-shadow: 0 6px 24px #0004;
  font: 600 14px/1.35 system-ui;
}
/* Confirmations sit above the drive card, leaving the turn guide visible. */
.toast:not(.error) {
  top: auto;
  bottom: 130px;
  left: 50%;
  transform: translateX(-50%);
  width: max-content;
  max-width: calc(100vw - 24px);
  padding-right: 14px;
}
.error {
  border-color: var(--card-over);
}
span {
  flex: 1;
  padding: 8px 0;
}
button {
  flex: none;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border-radius: 10px;
}
@media (max-height: 500px) {
  .toast.error {
    top: 12px;
  }
}
</style>
