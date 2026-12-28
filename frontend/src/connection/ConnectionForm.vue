<script setup lang="ts">
import { reactive } from "vue";
export interface Settings {
  gameGPS?: boolean;
  bind: string;
  port: number;
  source: string;
}
const props = defineProps<{
  value: Settings;
  gameAvailable?: boolean;
  gameRoute?: boolean;
  saving?: boolean;
  sender?: string;
  listening: boolean;
  error?: string;
}>();
defineEmits<{ save: [settings: Settings] }>();
const form = reactive({ ...props.value });
</script>
<template>
  <form @submit.prevent="$emit('save', { ...form })">
    <h2>Navigation &amp; telemetry</h2>
    <b>
      {{
        sender
          ? "Receiving from " + sender
          : listening
            ? "Waiting for telemetry"
            : "UDP port unavailable"
      }}
    </b>
    <small
      >In Motor Town, enable Telemetry Output and select Motor Town v1. Target
      this computer’s IPv4 address on port {{ form.port }}. Use 127.0.0.1 for
      the same PC.</small
    >
    <label
      >Listen address<input
        required
        v-model.trim="form.bind"
        placeholder="0.0.0.0"
    /></label>
    <label
      >UDP port<input
        type="number"
        required
        min="1024"
        max="65535"
        v-model.number="form.port"
    /></label>
    <label
      >Game IP filter<input v-model.trim="form.source" placeholder="Any sender"
    /></label>
    <p v-if="error" role="alert">{{ error }}</p>
    <button class="primary" :disabled="saving">
      {{ saving ? "Saving…" : "Save settings" }}
    </button>
  </form>
</template>
<style scoped>
label {
  display: grid;
  grid-template-columns: 1fr 1.4fr;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  font-weight: 600;
}
input {
  min-width: 0;
  width: 100%;
  padding: 10px;
  border: 1px solid #b8c2d6;
  border-radius: 9px;
  font: inherit;
  color: inherit;
}
.primary {
  margin-top: 16px;
  width: 100%;
  min-height: 42px;
}
[role="alert"] {
  color: #a52135;
}
</style>
