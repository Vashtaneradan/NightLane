<script setup lang="ts">
import { computed } from 'vue';
import { CARD_STEPS, gliderCard, MAX_SHIELD } from './gliderCard.ts';

/**
 * Properties of one glider (KONZEPT.md, section 8.9): five segments for each
 * value, from the lowest to the highest value of all gliders, and one shield
 * for each shield point.
 */
const props = defineProps<{ vehicle: number; color: string }>();

const card = computed(() => gliderCard(props.vehicle));
</script>

<template>
  <div class="stats" :style="{ '--c': color }">
    <template v-for="row in card.rows" :key="row.label">
      <span class="label">{{ row.label }}</span>
      <span class="segs" role="img" :aria-label="`${row.label} ${row.level} von ${CARD_STEPS}`">
        <i v-for="n in CARD_STEPS" :key="n" :class="{ full: n <= row.level }" />
      </span>
    </template>
    <span class="label">Schild</span>
    <span class="shields" role="img" :aria-label="`Schild ${card.shield} von ${MAX_SHIELD}`">
      <svg v-for="n in MAX_SHIELD" :key="n" viewBox="0 0 12 14" :class="{ full: n <= card.shield }">
        <path d="M6 1L11 3V7C11 10 8.8 12.2 6 13C3.2 12.2 1 10 1 7V3Z" />
      </svg>
    </span>
  </div>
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
</style>
