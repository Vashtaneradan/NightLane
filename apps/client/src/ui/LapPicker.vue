<script setup lang="ts">
import { LAP_CHOICES } from '@nightlane/shared';

/**
 * Number of laps next to the track in the lobby (KONZEPT.md, section 8.5): a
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
    <strong>{{ laps }}</strong>
    <span>Runden</span>
  </div>
</template>

<style scoped>
.laps {
  /* Above the map, also while a swipe moves it. */
  position: relative;
  z-index: 1;
  flex: none;
  align-self: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  width: 46px;
  font-variant-numeric: tabular-nums;
}
button {
  position: relative;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 1.5px solid #46536f;
  border-radius: 50%;
  background: #0a1020;
  color: #c3cde3;
  font: inherit;
  font-size: 17px;
  font-weight: 700;
  cursor: pointer;
}
/* The area for the finger is larger than the button. */
button::before {
  content: '';
  position: absolute;
  inset: -5px;
  border-radius: 50%;
}
button:active {
  background: #1b2742;
}
button.on {
  border-color: var(--accent);
  background: var(--accent);
  color: #04211f;
}
span {
  font-size: 12px;
  font-weight: 600;
  color: #a9b7d3;
}
strong {
  margin-bottom: -10px;
  font-size: 24px;
  font-weight: 800;
  line-height: 1.2;
}
</style>
