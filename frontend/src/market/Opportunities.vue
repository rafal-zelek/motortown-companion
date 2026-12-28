<script setup lang="ts">
import { ArrowRight, MapPin, Network, Truck } from "@lucide/vue";
import { label, type Flow, type Node } from "./economy";
import type { Opportunity } from "./opportunities";
defineEmits<{ show: [link: Flow]; chain: [n: Node]; pickup: [n: Node] }>();
defineProps<{ cards: Opportunity[]; selected?: Flow; telemetryMissing: boolean }>();
</script>
<template>
  <p v-if="telemetryMissing">Waiting for current production recipes.</p>
  <template v-else>
    <p>Each row is one recipe whose local stock is short of a named ingredient for one cycle. The count is recipes.</p>
    <p v-if="!cards.length">No reported ingredient shortages match this filter.</p>
  </template>
  <article v-for="card in cards" :key="card.id">
    <div class="title">
      <strong>{{ card.site.name }}</strong
      ><button @click="$emit('chain', card.site)">
        <Network :size="14" />Chain
      </button>
    </div>
    <small>{{ card.output || "Processing cycle" }}</small>
    <div v-for="m in card.missing" :key="m.key" class="ingredient">
      <div class="title">
        <b>{{ label(m.key) }}</b
        ><span
          >Short {{ m.required - m.qty }} · {{ m.qty }} of {{ m.required }} required</span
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
        <small>No contract identifies this specific cargo.</small>
        <button
          v-for="site in m.producers"
          :key="site.id"
          @click="$emit('pickup', site)"
        >
          Makes this cargo · {{ site.name }}
        </button>
      </template>
    </div>
  </article>
</template>
<style scoped>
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
