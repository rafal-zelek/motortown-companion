<script setup lang="ts">
import { computed } from "vue";
import { X } from "@lucide/vue";
import HistoryChart from "./HistoryChart.vue";
import type { Feature } from "./client.ts";
import { duration } from "./format.ts";
import { useStore } from "./store.ts";
defineEmits<{ close: [] }>();
const { connection, can, frame, age, state } = useStore();
const parts: [Feature, string, string][] = [
  ["official", "Jobs and stock", "The game server does not answer."],
  ["shipping", "Exact cargo, road distance and payments", "Needs the server mod."],
  ["production", "Recipes and batch progress", "Needs the server mod."],
  ["players", "Players", "Not reported."],
  ["companyFleet", "Company trucks", "Needs the server mod."],
  ["history", "Charts of the last 24 hours", "Not kept by this server."],
];
const summary = computed(() => state.value === "live" ? "The server answers. Everything updates by itself." : state.value === "stale" ? "The server stopped answering " + duration(age.value) + " ago." : state.value === "connecting" ? "Connecting to the server." : "There is no server to show.");
</script>
<template>
  <div class="mk-title"><h2>Server data</h2><button class="mk-icon" aria-label="Close server data" @click="$emit('close')"><X :size="20" /></button></div>
  <p>{{ summary }}<template v-if="frame"> Last update {{ duration(age) }} ago.</template></p>
  <ul class="mk-sources"><li v-for="[key, title, why] in parts" :key="key"><i :class="'mk-dot ' + (can(key) && connection.base ? 'working' : 'stopped')" /><span><b>{{ title }}</b><small>{{ can(key) && connection.base ? "Available" : why }}</small></span></li></ul>
  <dl v-if="connection.serverId" class="mk-facts"><div><dt>Server</dt><dd>{{ connection.serverId }}</dd></div><div v-if="frame"><dt>Sites</dt><dd>{{ frame.PointCount }}</dd></div><div v-if="frame"><dt>Jobs on the board</dt><dd>{{ frame.OrderCount.toLocaleString("en-GB") }}</dd></div></dl>
  <HistoryChart v-if="connection.base" kind="overview" id="server" title="Server over time" />
</template>
