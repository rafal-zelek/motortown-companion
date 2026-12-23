<script setup lang="ts">
defineProps<{
  speed?: number;
  distance?: number;
  minutes?: number;
  turn?: string;
  turnDistance?: number;
  destination: boolean;
  unreachable?: boolean;
}>();
defineEmits<{ stop: [] }>();
function length(m: number) {
  return m >= 1000 ? (m / 1000).toFixed(1) + " km" : Math.round(m) + " m";
}
</script>
<template>
  <article class="drive">
    <div class="speed">
      <strong>{{ speed === undefined ? "—" : Math.round(speed) }}</strong><small
        >km/h</small
      >
    </div>
    <div v-if="destination" class="instruction">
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
        }}{{ length(distance) }} left · {{ minutes }} min</span
      >
      <span v-else>Jeju Island</span>
    </div>
    <div v-else class="instruction">
      <b>Jeju Island</b
      ><span>{{
        speed === undefined ? "Waiting for telemetry" : "Choose a destination"
      }}</span>
    </div>
    <button
      v-if="destination"
      aria-label="End navigation"
      @click="$emit('stop')"
    >
      ×
    </button>
  </article>
</template>
<style scoped>
.drive {
  display: flex;
  align-items: center;
  gap: 15px;
  border-radius: 20px;
  padding: 12px 16px 12px 10px;
  background: #ffffffff;
  color: #162431;
  border: 1px solid #ffffff24;
  box-shadow: 0 6px 24px #0004;
  font: 15px system-ui;
  max-width: 400px;
}
.speed {
  min-width: 66px;
  text-align: center;
  border-right: 1px solid #ffffff26;
  padding-right: 10px;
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
  color: #536370;
  font-size: 12px;
}
b {
  color: #1d2b37;
  font-size: 17px;
}
.instruction {
  flex: 1;
}
button {
  display: grid;
  place-items: center;
  padding: 0;
  line-height: 1;
  border: none;
  background: #5939bd;
  color: #fff;
  border-radius: 50%;
  width: 36px;
  height: 36px;
  font-size: 24px;
  cursor: pointer;
}
</style>
