<script setup lang="ts">
import { computed } from 'vue';
import { GLIDER_STATS, STANDARD_GLIDER, STANDARD_WEIGHT, type GliderStats } from '@nightlane/shared';

/**
 * Properties of one glider (KONZEPT.md, section 8.9): five segments for each
 * value, from the lowest to the highest value of all gliders, and one shield
 * for each shield point.
 */
const props = defineProps<{ vehicle: number; color: string; on: boolean }>();

/** Number of segments of a row. */
const STEPS = 5;
const accel = (g: GliderStats) => STANDARD_WEIGHT / g.weight;
const ROWS: { label: string; value: (g: GliderStats) => number }[] = [
  { label: 'Beschleunigung', value: accel },
  { label: 'Tempo', value: (g) => g.maxSpeed },
  { label: 'Grip', value: (g) => g.grip },
];
const MAX_SHIELD = Math.max(...GLIDER_STATS.map((g) => g.shield));

/** Filled segments: 1 for the lowest value of all gliders, 5 for the highest. */
function level(value: (g: GliderStats) => number, g: GliderStats): number {
  const all = GLIDER_STATS.map(value);
  const min = Math.min(...all);
  const max = Math.max(...all);
  return max > min ? 1 + Math.round(((STEPS - 1) * (value(g) - min)) / (max - min)) : STEPS;
}

const stats = computed(() => GLIDER_STATS[props.vehicle] ?? (GLIDER_STATS[STANDARD_GLIDER] as GliderStats));
const rows = computed(() => ROWS.map((r) => ({ label: r.label, level: level(r.value, stats.value) })));
</script>

<template>
  <div v-if="on" class="stats" :style="{ '--c': color }">
    <template v-for="row in rows" :key="row.label">
      <span class="label">{{ row.label }}</span>
      <span class="segs" role="img" :aria-label="`${row.label} ${row.level} von ${STEPS}`">
        <i v-for="n in STEPS" :key="n" :class="{ full: n <= row.level }" />
      </span>
    </template>
    <span class="label">Schild</span>
    <span class="shields" role="img" :aria-label="`Schild ${stats.shield} von ${MAX_SHIELD}`">
      <svg v-for="n in MAX_SHIELD" :key="n" viewBox="0 0 12 14" :class="{ full: n <= stats.shield }">
        <path d="M6 1L11 3V7C11 10 8.8 12.2 6 13C3.2 12.2 1 10 1 7V3Z" />
      </svg>
    </span>
  </div>
  <p v-else class="off">Eigenschaften aus: Alle Gleiter fahren gleich.</p>
</template>

<style scoped>
.stats {
  display: grid;
  grid-template-columns: minmax(104px, auto) 1fr;
  align-items: center;
  gap: 9px 12px;
  font-size: 11px;
}
.label {
  color: #c3cde3;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.segs {
  display: flex;
  gap: 4px;
  height: 8px;
}
.segs i {
  flex: 1;
  border-radius: 2px;
  background: rgba(143, 163, 199, 0.16);
  transition: background-color 0.2s ease-out;
}
.segs i.full {
  background: var(--c);
  box-shadow: 0 0 6px color-mix(in oklab, var(--c) 55%, transparent);
}
.shields {
  display: flex;
  gap: 8px;
}
.shields svg {
  width: 14px;
  height: 16px;
  fill: none;
  stroke: rgba(143, 163, 199, 0.35);
  stroke-width: 1.2;
}
.shields svg.full {
  fill: var(--c);
  stroke: var(--c);
  filter: drop-shadow(0 0 3px var(--c));
}
.off {
  margin: 0;
  font-size: 13px;
  color: var(--muted);
}
</style>
