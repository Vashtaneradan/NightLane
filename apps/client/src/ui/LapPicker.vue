<script setup lang="ts">
import { LAP_CHOICES } from '@nightlane/shared';

/**
 * Number of laps in the top row of the track card (KONZEPT.md, section 8.5): a
 * short, a medium and a long race. The host has a button for each. All other
 * players only see the number that the host chose.
 */
defineProps<{ laps: number; editable: boolean }>();
const emit = defineEmits<{ choose: [laps: number] }>();
</script>

<template>
  <div v-if="editable" class="laps" role="group" aria-label="Anzahl der Runden">
    <span aria-hidden="true">Runden</span>
    <button v-for="n in LAP_CHOICES" :key="n" :aria-pressed="n === laps" :aria-label="`${n} Runden`" :title="`${n} Runden`" :class="{ on: n === laps }" @click="emit('choose', n)">{{ n }}</button>
  </div>
  <div v-else class="laps">
    <span>Runden</span>
    <strong>{{ laps }}</strong>
  </div>
</template>

<style scoped>
.laps {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 34px;
  font-variant-numeric: tabular-nums;
}
span {
  margin-right: 4px;
  font-size: 13px;
  font-weight: 600;
  color: #c3cde3;
}
button {
  position: relative;
  width: 38px;
  height: 34px;
  padding: 0;
  border: 1.5px solid transparent;
  border-radius: 10px;
  background: none;
  color: #a9b7d3;
  font: inherit;
  font-size: 17px;
  font-weight: 700;
  cursor: pointer;
}
/* The area for the finger is larger than the button. */
button::before {
  content: '';
  position: absolute;
  inset: -7px -3px;
}
button:active {
  background: #1b2742;
}
button.on {
  border-color: var(--accent);
  background: rgba(63, 230, 216, 0.16);
  color: var(--accent);
}
strong {
  font-size: 19px;
  font-weight: 800;
  line-height: 1;
}
</style>
