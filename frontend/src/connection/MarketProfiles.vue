<script setup lang="ts">
import { onMounted, ref } from "vue";
const props = defineProps<{ token: string }>();
type Profiles = { selected: string; servers: Record<string, string> };
const profiles = ref<Profiles>();
const id = ref(""), address = ref(""), busy = ref(false), message = ref("");
async function request(next?: Profiles) {
  busy.value = true;
  message.value = "";
  try {
    const response = await fetch("/api/market-profiles", {
      method: next ? "POST" : "GET",
      headers: { "X-Launcher": props.token, "Content-Type": "application/json" },
      body: next ? JSON.stringify(next) : undefined,
    });
    if (!response.ok) throw Error(await response.text());
    profiles.value = await response.json() as Profiles;
    select(profiles.value.selected);
    if (next) message.value = "Saved.";
  } catch (e) {
    message.value = e instanceof Error ? e.message : "Could not access Market profiles.";
  } finally { busy.value = false; }
}
function select(name: string) {
  id.value = name;
  address.value = profiles.value && Object.hasOwn(profiles.value.servers, name)
    ? profiles.value.servers[name] : "";
}
function save() {
  if (!profiles.value) return;
  const name = id.value.trim();
  void request({ selected: name, servers: { ...profiles.value.servers, [name]: address.value.trim() } });
}
function remove() {
  if (!profiles.value) return;
  const { [id.value]: removed, ...servers } = profiles.value.servers;
  void request({ selected: profiles.value.selected === id.value ? "" : profiles.value.selected, servers });
}
onMounted(() => request());
</script>
<template>
  <section>
    <h2>Market server</h2>
    <form v-if="profiles" @submit.prevent="save">
      <small>Active profile: {{ profiles.selected || "Offline map" }}</small>
      <label>Saved server
        <select :value="Object.hasOwn(profiles.servers, id) ? id : ''" @change="select(($event.target as HTMLSelectElement).value)">
          <option value="">New profile</option>
          <option v-for="name in Object.keys(profiles.servers).sort()" :key="name">{{ name }}</option>
        </select>
      </label>
      <label>Game server name <input v-model="id" required maxlength="128" /></label>
      <label>Market API URL <input v-model="address" type="url" required maxlength="1024" placeholder="https://market.example/api/market/" /></label>
      <div>
        <button class="primary" :disabled="busy">Save and use</button>
        <button type="button" :disabled="busy || !profiles.selected" @click="request({ ...profiles, selected: '' })">Use offline map</button>
        <button type="button" :disabled="busy || !Object.hasOwn(profiles.servers, id)" @click="remove">Remove profile</button>
      </div>
    </form>
    <small role="status">{{ message }}</small>
  </section>
</template>
<style scoped>
form, label { display: grid; gap: 5px }
form { gap: 9px; margin-top: 6px }
input { font: inherit; padding: 6px; min-width: 0 }
form div { display: flex; gap: 6px; flex-wrap: wrap }
</style>
