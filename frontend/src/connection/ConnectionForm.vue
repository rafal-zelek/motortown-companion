<script setup lang="ts">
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
const share = ref(props.links.find((l) => !l.startsWith("http://127.")) || "");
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
    <template v-if="share">
      <h3>Connect a phone</h3>
      <select aria-label="Network address" v-model="share">
        <option v-for="l in links" :key="l" :value="l">
          {{ l.split("#")[0] }}
        </option>
      </select>
      <img
        width="176"
        height="176"
        :src="'/api/qr?url=' + encodeURIComponent(share)"
        alt="Scan to open the map"
      />
      <small>Private session link. Only share on a trusted network.</small>
    </template>
  </form>
</template>
<style scoped>
img {
  display: block;
  margin: auto;
}
h3 {
  margin-top: 20px;
}
.row {
  justify-content: space-between;
}
</style>
