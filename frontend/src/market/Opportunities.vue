<script setup lang="ts">
import { computed, ref } from "vue";
import { ArrowRight, MapPin, Network, Truck } from "@lucide/vue";
import { label, type Flow, type Node } from "./economy";
import type { Opportunity } from "./opportunities";
defineEmits<{ show: [link: Flow]; chain: [n: Node]; pickup: [n: Node] }>();
const objective = ref("profit");
const props = defineProps<{ cards: Opportunity[]; selected?: Flow }>();
const plan = computed(() => {
  const link = props.cards.flatMap((c) => c.missing.flatMap((m) => m.deliveries))[0];
  const km = link?.km ?? 0;
  const units = link?.qty ?? 0;
  const capacity = 2500;
  const cargo = Math.min(capacity, units * 35);
  const payout = Math.round(120 + km * 18 + units * 45);
  return { link, km, units, capacity, cargo, payout, rate: km ? Math.round(payout / km) : 0 };
});
</script>
<template>
  <div class="intro">
    <strong>What to haul</strong
    ><small
      >Based on recorded stock and recipes. Check job availability in
      game.</small
    >
  </div>
  <section class="planner">
    <div class="planner-head">
      <div>
        <strong>Route planner preview</strong>
        <small>Demo values until payment and vehicle-capacity fields are exported.</small>
      </div>
      <select v-model="objective" aria-label="Planning objective">
        <option value="profit">Max profit</option>
        <option value="load">Fill capacity</option>
        <option value="region">Develop region</option>
      </select>
    </div>
    <div class="metrics">
      <div><b>{{ plan.payout.toLocaleString() }} cr</b><small>estimated payout</small></div>
      <div><b>{{ plan.rate }} cr/km</b><small>estimated rate</small></div>
      <div><b>{{ plan.cargo }} / {{ plan.capacity }} kg</b><small>mock vehicle load</small></div>
      <div><b>+{{ objective === 'region' ? 8 : objective === 'load' ? 4 : 2 }}</b><small>region score</small></div>
    </div>
    <small class="mock-note">Mock formula: distance, recorded quantity and a fixed 2,500 kg vehicle profile. This is not a game payout.</small>
  </section>
  <p v-if="!cards.length">
    No recorded ingredient shortages match this filter.
  </p>
  <article v-for="card in cards" :key="card.id">
    <div class="title">
      <strong>{{ card.site.name }}</strong
      ><button @click="$emit('chain', card.site)">
        <Network :size="14" />Chain
      </button>
    </div>
    <small>Next batch · {{ card.output }}</small>
    <div v-for="m in card.missing" :key="m.key" class="ingredient">
      <div class="title">
        <b>{{ label(m.key) }}</b
        ><span
          >{{ m.qty
          }}<template v-if="m.capacity"> / {{ m.capacity }}</template> in
          stock</span
        >
      </div>
      <template v-for="link in m.deliveries" :key="link.id">
        <button
          class="trip"
          :aria-pressed="selected?.id === link.id"
          @click="$emit('show', link)"
        >
          <Truck :size="17" />
          <div>
            <b>{{ link.from.name }}</b
            ><small
              >{{ link.qty }} {{ link.qty === 1 ? "unit" : "units" }} recorded
              <template v-if="link.km > 0"
                >· {{ link.km.toFixed(1) }} km</template
              ></small
            >
          </div>
          <ArrowRight :size="16" />
        </button>
        <div class="detail" v-if="selected?.id === link.id">
          <small>Deliver to {{ link.to.name }}</small
          ><button @click="$emit('pickup', link.from)">
            <MapPin :size="14" />Show pickup
          </button>
        </div>
      </template>
      <template v-if="!m.deliveries.length">
        <small>No matching delivery recorded.</small>
        <button
          v-for="site in m.producers"
          :key="site.id"
          @click="$emit('pickup', site)"
        >
          Possible source · {{ site.name }}
        </button>
      </template>
    </div>
  </article>
  <small
    >Only confirmed input quantities below one batch are included. Empty reports
    are ignored. Routes on the map link recorded pickup and drop-off
    sites.</small
  >
</template>
<style scoped>
.intro {
  display: grid;
  gap: 4px;
  padding: 2px 4px 10px;
}
.planner {
  border: 1px solid #b9dbe5;
  border-radius: 16px;
  padding: 12px;
  margin-bottom: 14px;
  background: linear-gradient(135deg, #effcff, #f8f5ff);
  color: #172734;
}
.planner-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
.planner-head > div { display: grid; gap: 3px; }
.planner-head strong { font-size: 16px; }
select { border: 1px solid #b9c9d4; border-radius: 8px; padding: 7px; background: white; color: #203646; }
.metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 7px; margin-top: 12px; }
.metrics div { background: rgba(255,255,255,.82); border-radius: 10px; padding: 8px; min-width: 0; }
.metrics b { display: block; font-size: 14px; white-space: nowrap; }
.metrics small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mock-note { margin-top: 9px; color: #6b5c82; }
article {
  border: 1px solid #d6e0e9;
  border-radius: 16px;
  padding: 12px;
  margin-bottom: 12px;
  color: #172734;
  background: white;
}
small {
  display: block;
  color: #54687d;
  font-size: 12px;
  line-height: 1.45;
}
.title,
.trip,
.detail,
button {
  display: flex;
  align-items: center;
  gap: 6px;
}
.title,
.detail {
  justify-content: space-between;
  font-size: 14px;
}
.title strong {
  font-size: 17px;
}
.title span {
  color: #ae2140;
  background: #ffe8eb;
  padding: 3px 7px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 650;
}
button {
  color: #25445a;
  padding: 7px 10px;
  background: #edf3f7;
  font-size: 12px;
}
.ingredient {
  border-top: 1px solid #e6ecf0;
  margin-top: 10px;
  padding-top: 10px;
  display: grid;
  gap: 7px;
}
.trip {
  width: 100%;
  text-align: left;
  background: #e4f9fa;
  color: #08505a;
  font-size: 13px;
  border-radius: 11px;
  gap: 10px;
}
.trip div {
  flex: 1;
}
.trip small {
  font-weight: 500;
}
.trip:hover,
.trip[aria-pressed="true"] {
  background: #dcd4ff;
  color: #46219a;
}
.detail button {
  background: #35daf8;
  flex-shrink: 0;
}
</style>
