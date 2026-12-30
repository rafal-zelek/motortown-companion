<script setup lang="ts">
import { X } from "@lucide/vue";
import { distanceText as length } from "../map/search";
defineProps<{
  tripOnly?: boolean;
  targetLabel?: string;
  minimap?: string;
  minimapMeters?: number;
  limit?: number;
  estimated?: boolean;
  speed?: number;
  distance?: number;
  minutes?: number;
  turn?: string;
  turnDistance?: number;
  destination: boolean;
  arrived?: boolean;
  unreachable?: boolean;
  offline?: boolean;
  // Navigation is being ended; it can still be undone.
  ending?: boolean;
}>();
defineEmits<{ stop: []; undo: [] }>();
</script>
<template>
  <article class="drive">
    <div
      class="speed"
      :class="{
        over: limit && speed !== undefined && Math.round(speed) > limit,
      }"
    >
      <strong>{{ speed === undefined ? "—" : Math.round(speed) }}</strong><small
        >km/h</small
      >
    </div>
    <div
      v-if="limit"
      class="limit"
      :class="{ estimated }"
      :aria-label="
        (estimated ? 'Estimated speed limit ' : 'Speed limit ') +
        limit +
        ' km/h'
      "
    >
      {{ limit }}<small v-if="estimated">EST</small>
    </div>
    <div v-if="offline" class="instruction" role="status">
      <b>Companion unreachable, reconnecting…</b>
    </div>
    <div v-else-if="ending" class="instruction" role="status">
      <b>Navigation ended</b>
    </div>
    <div v-else-if="arrived" class="instruction"><b>Arrived</b></div>
    <div v-else-if="destination" class="instruction">
      <small v-if="targetLabel" class="target-label">{{ targetLabel }}</small>
      <template
        v-if="
          tripOnly &&
          speed !== undefined &&
          distance !== undefined &&
          distance >= 25 &&
          !unreachable
        "
      >
        <b>{{ minutes }} min</b><span>{{ length(distance) }} left</span>
      </template>
      <template v-else>
        <b>{{
          speed === undefined
            ? "Waiting for GPS"
            : unreachable
              ? "No road connection"
              : distance === undefined
                ? "Finding a road…"
                : distance < 25
                  ? "Arrived"
                  : turn || "Continue ahead"
        }}</b>
        <span v-if="distance !== undefined"
          >{{ turnDistance !== undefined ? length(turnDistance) + " · " : ""
          }}{{ length(distance) }} left · {{ minutes }}&nbsp;min</span
        >
        <span v-else>Jeju Island</span>
      </template>
    </div>
    <div v-else-if="minimap" class="instruction">
      <small class="target-label">Minimap · {{ minimap }}</small>
      <b v-if="minimapMeters !== undefined && minimapMeters >= 0">
        {{ length(minimapMeters) }} left
      </b>
      <span>Route unavailable</span>
    </div>
    <div v-else class="instruction">
      <b>Jeju Island</b
      ><span>{{
        speed === undefined ? "Waiting for telemetry" : "Choose a destination"
      }}</span>
    </div>
    <button v-if="ending && !offline" class="undo" @click="$emit('undo')">
      Undo
    </button>
    <button
      v-else-if="destination && !offline"
      aria-label="End navigation"
      @click="$emit('stop')"
    >
      <X :size="21" :stroke-width="2.6" aria-hidden="true" />
    </button>
  </article>
</template>
<style scoped>
.drive {
  display: flex;
  align-items: center;
  gap: 10px;
  border-radius: 20px;
  padding: 12px 16px 12px 10px;
  background: var(--card-bg);
  color: var(--card-text);
  border: 1px solid var(--card-divider);
  box-shadow: 0 6px 24px #0004;
  font: 15px system-ui;
  max-width: 400px;
}
.speed {
  min-width: 50px;
  text-align: center;
  border-right: 1px solid var(--card-divider);
  padding-right: 0;
  font-variant-numeric: tabular-nums;
}
strong {
  font-size: 30px;
  line-height: 1.05;
  letter-spacing: -1px;
}
small,
span {
  display: block;
  color: var(--card-muted);
  font-size: 12px;
}
b {
  color: var(--card-text);
  font-size: 17px;
}
.instruction {
  flex: 1;
}
.target-label {
  color: var(--card-accent);
  font: 750 12px/1.35 system-ui;
  margin-bottom: 2px;
  text-wrap: balance;
}
.limit {
  position: relative;
  display: grid;
  place-items: center;
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 4px solid #e72c42;
  background: white;
  color: #101722;
  font: 800 18px/1 system-ui;
  letter-spacing: -0.7px;
}
.limit small {
  position: absolute;
  top: calc(100% - 1px);
  background: #fff;
  color: #445066;
  padding: 1px 3px;
  font-size: 9px;
  letter-spacing: 0.5px;
}
.over strong {
  color: var(--card-over);
}
@media (max-width: 370px) {
  .drive {
    gap: 6px;
    padding: 10px 8px;
  }
  .speed {
    min-width: 42px;
  }
  .limit {
    width: 37px;
    height: 37px;
    font-size: 15px;
  }
  strong {
    font-size: 25px;
  }
  b {
    font-size: 14px;
  }
}
button {
  flex: none;
  display: grid;
  place-items: center;
  padding: 0;
  line-height: 1;
  border: none;
  background: #5939bd;
  color: #fff;
  border-radius: 50%;
  width: 44px;
  height: 44px;
  font-size: 24px;
  cursor: pointer;
}
.undo {
  width: auto;
  padding: 0 18px;
  border-radius: 22px;
  font: 700 15px system-ui;
}
</style>
