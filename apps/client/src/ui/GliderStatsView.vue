<script setup lang="ts">
import { computed } from 'vue';
import { GLIDER_STATS, STANDARD_GLIDER, STANDARD_WEIGHT, type GliderStats } from '@nightlane/shared';

/**
 * Properties of one glider as bars (KONZEPT.md, section 8.9). Each bar goes
 * from the lowest to the highest value of all gliders. The thin mark is the
 * standard glider (Stern).
 */
const props = defineProps<{ vehicle: number; color: string; on: boolean }>();

const accel = (g: GliderStats) => STANDARD_WEIGHT / g.weight;
const ROWS: { label: string; value: (g: GliderStats) => number }[] = [
  { label: 'Beschleunigung', value: accel },
  { label: 'Tempo', value: (g) => g.maxSpeed },
  { label: 'Grip', value: (g) => g.grip },
];
const MAX_SHIELD = Math.max(...GLIDER_STATS.map((g) => g.shield));

/** Width of a bar in percent: 15 % for the lowest value, 100 % for the highest. */
function width(value: (g: GliderStats) => number, g: GliderStats): number {
  const all = GLIDER_STATS.map(value);
  const min = Math.min(...all);
  const max = Math.max(...all);
  return max > min ? 15 + (85 * (value(g) - min)) / (max - min) : 100;
}

const stats = computed(() => GLIDER_STATS[props.vehicle] ?? (GLIDER_STATS[STANDARD_GLIDER] as GliderStats));
const standard = GLIDER_STATS[STANDARD_GLIDER] as GliderStats;
</script>

<template>
  <div v-if="on" class="stats" :style="{ '--c': color }">
    <template v-for="row in ROWS" :key="row.label">
      <span class="label">{{ row.label }}</span>
      <span class="bar">
        <i :style="{ width: `${width(row.value, stats)}%` }" />
        <b :style="{ left: `${width(row.value, standard)}%` }" />
      </span>
    </template>
    <span class="label">Schild</span>
    <span class="pips">
      <i v-for="n in MAX_SHIELD" :key="n" :class="{ full: n <= stats.shield }" />
    </span>
  </div>
  <p v-else class="off">Eigenschaften aus: Alle Gleiter fahren gleich.</p>
</template>

<style scoped>
.stats {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 5px 10px;
  max-width: 340px;
  font-size: 12px;
}
.label {
  color: var(--muted);
}
.bar {
  position: relative;
  height: 6px;
  border-radius: 3px;
  background: rgba(143, 163, 199, 0.15);
}
.bar i {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: 3px;
  background: var(--c);
  box-shadow: 0 0 6px color-mix(in oklab, var(--c) 50%, transparent);
  transition: width 0.25s ease-out;
}
.bar b {
  position: absolute;
  top: -2px;
  bottom: -2px;
  width: 1.5px;
  margin-left: -1px;
  background: rgba(232, 238, 252, 0.7);
}
.pips {
  display: flex;
  gap: 3px;
}
.pips i {
  width: 14px;
  height: 6px;
  border-radius: 2px;
  border: 1px solid color-mix(in oklab, var(--c) 45%, transparent);
}
.pips i.full {
  background: var(--c);
  border-color: var(--c);
}
.off {
  margin: 0;
  font-size: 12px;
  color: var(--muted);
}
</style>
