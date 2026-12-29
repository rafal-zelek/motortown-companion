<script setup lang="ts">
import { computed, ref } from "vue";
import graph from "./cargoChain.json";
import { label } from "./economy";

const sites = [...new Set(graph.edges.map(([from]) => from))].sort();
const site = ref(sites[0]);
const connections = computed(() =>
  graph.edges.filter(([from]) => from === site.value),
);
</script>
<template>
  <details class="potential">
    <summary>Potential cargo connections</summary>
    <p>
      Static cargo graph. Availability and active contracts require a server
      observation.
    </p>
    <label
      >Pickup site
      <select v-model="site">
        <option v-for="name in sites" :key="name">{{ name }}</option>
      </select></label
    >
    <ul>
      <li v-for="([, to, cargo], index) in connections" :key="index">
        {{ label(cargo) }} → {{ to }}
      </li>
    </ul>
  </details>
</template>
<style scoped>
.potential {
  margin: 8px 0;
  font-size: 13px;
}
.potential select {
  max-width: 100%;
}
.potential ul {
  max-height: 28vh;
  overflow: auto;
}
</style>
