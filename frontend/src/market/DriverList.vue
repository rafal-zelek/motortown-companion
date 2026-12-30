<script setup lang="ts">
import { computed } from "vue";
import { label } from "./economy.ts";
import { clock, credits, duration, kilometres } from "./format.ts";
import { useNavigate } from "./navigate.ts";
import { driverText } from "./driverText.ts";
import { useStore } from "./store.ts";
const { drivers, frame, can, state } = useStore();
const { open } = useNavigate();
const groups = computed(() => [
  { title: "Company trucks", rows: drivers.value.filter((d) => d.kind === "ai") },
  { title: "Players", rows: drivers.value.filter((d) => d.kind === "player") },
].filter((g) => g.rows.length));
const attention = computed(() => drivers.value.filter((d) => d.status === "stuck").length);
const ledger = computed(() => frame.value?.Ledger);
</script>
<template>
  <h2 class="mk-sr">Drivers</h2>
  <p v-if="attention" class="mk-note red" role="status"><span><b>{{ attention }} {{ attention === 1 ? "truck stands" : "trucks stand" }} on the road with cargo.</b> It may be stuck.</span></p>
  <div v-if="!drivers.length" class="mk-empty small"><p>{{ state === "stale" ? "Positions are too old to show. They return when the server answers." : can("players") ? "Nobody is on the road right now." : "This server does not report drivers." }}</p></div>
  <section v-for="g in groups" :key="g.title" class="mk-section">
    <h3>{{ g.title }} <span>{{ g.rows.length }}</span></h3>
    <div class="mk-list">
      <button v-for="d in g.rows" :key="d.id" class="mk-row" :data-open="'driver/' + d.id" @click="open('driver', d.id)">
        <span class="mk-line"><b>{{ d.title }}</b><span class="mk-state" :class="{ red: d.status === 'stuck' }">{{ driverText(d) }}</span></span>
        <span class="mk-route">{{ d.cargo?.length ? d.cargo.map((c) => c.qty + " " + label(c.key)).join(", ") : d.vehicle && d.cargo ? "Empty" : d.vehicle ? "Cargo not reported" : "No vehicle" }}</span>
        <span class="mk-meta"><span v-if="d.nearest">{{ d.nearest.km < 0.3 ? "at " : kilometres(d.nearest.km) + " from " }}{{ d.nearest.name }}</span><span v-if="d.still">standing for {{ duration(d.still) }}</span></span>
      </button>
    </div>
  </section>
  <p v-if="drivers.length && !can('companyFleet')" class="mk-fine">Company trucks need the server mod. Only players are shown.</p>
  <section v-if="ledger" class="mk-section">
    <h3>Latest payments</h3>
    <details v-if="ledger.companyCount !== null"><summary>Company deliveries</summary>
      <p v-if="!ledger.receipts.length">No company has been paid for cargo yet.</p>
      <ul class="mk-ledger"><li v-for="r in ledger.receipts" :key="r.company + r.sequence"><span>{{ ledger.companies[r.company] || "Company" }}</span><b>{{ credits(r.paid) }}</b></li></ul>
    </details>
    <details><summary>Player deliveries</summary>
      <p v-if="!ledger.playerRewards?.length">No player has been paid for cargo since the server started.</p>
      <ul class="mk-ledger"><li v-for="(r, i) in ledger.playerRewards" :key="r.at + '/' + i"><span>{{ clock(r.at) }}</span><b>{{ r.amounts.map(credits).join(" + ") }}</b></li></ul>
    </details>
  </section>
</template>
