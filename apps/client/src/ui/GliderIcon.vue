<script setup lang="ts">
import { computed } from 'vue';
import { vehicle, WING_SHADE } from '../game/vehicles.ts';

/** One glider in the top view, nose to the right (KONZEPT.md, section 8.8). */
const props = defineProps<{ vehicle: number; color: string }>();

const v = computed(() => vehicle(props.vehicle));

/** Fins and panels: the player color, mixed with the night background like in the race. */
function darker(shade: number): string {
  const n = Number.parseInt(props.color.slice(1), 16);
  const bg = [5, 8, 15];
  const mix = [16, 8, 0].map((shift, i) => Math.round(((n >> shift) & 255) * (1 - shade) + (bg[i] ?? 0) * shade));
  return `rgb(${mix.join(' ')})`;
}
const dark = computed(() => darker(WING_SHADE));
const wing = computed(() => darker(v.value.wingShade ?? WING_SHADE));
</script>

<template>
  <svg class="glider" viewBox="-56 -28 112 56" aria-hidden="true">
    <!-- y points up like in the race, so that the shape looks the same. -->
    <g transform="scale(1 -1)">
      <path v-if="v.wing" :d="v.wing" :fill="wing" />
      <path :d="v.body" :fill="color" />
      <path v-if="v.panel" :d="v.panel" :fill="dark" fill-opacity="0.7" />
      <path :d="v.cockpit" fill="#05080f" fill-opacity="0.62" />
      <path :d="v.engines" fill="#ffffff" />
      <circle v-for="(l, i) in v.lights" :key="i" :cx="l.x" :cy="l.y" r="1.6" fill="#fff3d6" />
    </g>
  </svg>
</template>
