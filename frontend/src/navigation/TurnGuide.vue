<script setup lang="ts">
import type { Lane, Direction } from "./lanes";
defineProps<{
  side: Direction;
  label: string;
  distance: number;
  lanes?: Lane[];
}>();
const paths: Record<Direction, string> = {
  straight: "M24 43V6 M16 14L24 6L32 14",
  left: "M24 43V24Q24 15 15 15H5 M13 7L5 15L13 23",
  right: "M24 43V24Q24 15 33 15H43 M35 7L43 15L35 23",
  uturn: "M34 43V18A11 11 0 0 0 12 18V32 M4 24L12 32L20 24",
};
</script>
<template>
  <section class="guide" aria-label="Upcoming maneuver">
    <div class="cue">
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path :d="paths[side]" />
      </svg>
      <div>
        <strong>{{
          distance < 8
            ? "Now"
            : distance >= 1000
              ? (distance / 1000).toFixed(1) + " km"
              : Math.round(distance / 5) * 5 + " m"
        }}</strong><span>{{ label }}</span>
      </div>
    </div>
    <div v-if="lanes?.length" class="lanes" aria-label="Lane guidance">
      <div
        v-for="(lane, i) in lanes"
        :key="i"
        :class="{ chosen: lane.selected }"
        :aria-label="'Lane ' + (i + 1) + (lane.selected ? ' on route' : '')"
      >
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <path
            v-for="d in lane.directions.filter(
              (d) => !lane.selected || d !== side,
            )"
            :key="d"
            :d="paths[d]"
          />
          <path v-if="lane.selected" :d="paths[side]" class="route" />
        </svg>
      </div>
    </div>
  </section>
</template>
<style scoped>
.guide {
  background: #152a42;
  color: white;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-radius: 20px;
  box-shadow: 0 6px 24px #0e223c35;
  padding: 12px;
  gap: 6px;
  max-width: 365px;
}
.cue,
.lanes {
  display: flex;
  align-items: center;
  gap: 9px;
}
svg {
  display: block;
  width: 45px;
  height: 45px;
  fill: none;
  stroke: currentColor;
  stroke-width: 4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.cue svg {
  color: #58e5ff;
}
strong,
span {
  display: block;
  white-space: nowrap;
}
strong {
  font: 800 28px/1.1 system-ui;
  letter-spacing: -0.7px;
}
span {
  font-size: 14px;
  color: #dcecff;
}
.lanes {
  gap: 4px;
  padding-left: 9px;
  border-left: 1px solid #ffffff36;
}
.lanes div {
  padding: 5px 2px;
  color: #97acbf;
  border-radius: 10px;
}
.lanes svg {
  width: 36px;
  height: 39px;
  stroke-width: 3.3;
}
.chosen {
  background: #24516a;
  box-shadow: inset 0 -3px #56e7ff;
}
.route {
  stroke: #56e7ff;
  stroke-width: 4.5;
}
@media (max-width: 365px) {
  .guide {
    padding: 9px;
  }
  .cue {
    gap: 4px;
  }
  .cue svg {
    width: 32px;
  }
  .lanes svg {
    width: 28px;
  }
  strong {
    font-size: 23px;
  }
  span {
    font-size: 12px;
  }
}
</style>
