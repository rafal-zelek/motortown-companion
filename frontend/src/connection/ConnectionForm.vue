<script setup lang="ts">
import { QrcodeSvg } from "qrcode.vue";
import { reactive, ref } from "vue";
export interface Settings {
  bind: string;
  port: number;
  source: string;
}
const props = defineProps<{
  value: Settings;
  links: string[];
  sender?: string;
  listening: boolean;
  error?: string;
}>();
defineEmits<{ save: [settings: Settings]; close: [] }>();
const form = reactive({ ...props.value });
const addresses = [
  ...new Set(
    [
      import.meta.env.VITE_MAP_URL,
      location.origin + "/",
      ...props.links,
    ].filter(
      (link): link is string =>
        !!link && !/^https?:\/\/(127\.|localhost|\[::1\])/.test(link),
    ),
  ),
];
const share = ref(addresses[0]);
</script>
<template>
  <form @submit.prevent="$emit('save', { ...form })">
    <div class="row">
      <b>Connection</b
      ><button
        type="button"
        aria-label="Close settings"
        @click="$emit('close')"
      >
        ×
      </button>
    </div>
    <section v-if="share">
      <b>Open map on phone</b>
      <QrcodeSvg
        :value="share"
        :size="165"
        :margin="4"
        level="M"
        role="img"
        aria-label="Scan to open the map"
      />
      <select
        v-if="addresses.length > 1"
        aria-label="Network address"
        v-model="share"
      >
        <option v-for="l in addresses" :key="l" :value="l">{{ l }}</option>
      </select>
      <small v-else>{{ share }}</small>
    </section>
    <p>
      {{
        sender
          ? "Receiving from " + sender
          : listening
            ? "Waiting for telemetry"
            : "UDP port unavailable"
      }}
    </p>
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
    <button class="primary">Save settings</button>
  </form>
</template>
<style scoped>
section {
  text-align: center;
  margin-bottom: 16px;
}
svg {
  display: block;
  margin: auto;
}

.row {
  justify-content: space-between;
}
</style>
