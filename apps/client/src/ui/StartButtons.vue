<script setup lang="ts">
import { computed } from 'vue';
import type { LobbyPlan } from '@nightlane/shared';
import { CUP } from './cup.ts';

/**
 * Start of the host (KONZEPT.md, section 8.5): a large button for a single
 * race on the chosen track, and a small one with a cup for a Grand Prix.
 * A Grand Prix needs a second player and a second track. Without them, there
 * is only the large button.
 */
const props = defineProps<{ plan: LobbyPlan | null; players: number }>();
const emit = defineEmits<{ start: [grandPrix: boolean] }>();

const ok = computed(() => props.plan?.ok === true);
/** While no track fits, the cup stays, so the lobby does not change its shape. */
const hasGrandPrix = computed(() => props.players > 1 && (!ok.value || (props.plan?.grandPrix.length ?? 0) > 1));
</script>

<template>
  <div class="start">
    <button class="race" data-sound="confirm" :disabled="!ok" @click="emit('start', false)">Rennen starten</button>
    <button v-if="hasGrandPrix" class="grand-prix" data-sound="confirm" :disabled="!ok" @click="emit('start', true)">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="CUP" /></svg>
      Grand Prix
    </button>
  </div>
</template>

<style scoped>
.start {
  flex: none;
  display: flex;
  gap: 10px;
  min-height: 56px;
}
button {
  border: none;
  border-radius: 14px;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
button:disabled {
  opacity: 0.45;
  cursor: default;
}
button:active:not(:disabled) {
  filter: brightness(1.12);
}
/* The two colors of the logo. */
.race {
  flex: 1;
  min-width: 0;
  background: #3fe6d8;
  color: #04211f;
  font-size: 18px;
}
.grand-prix {
  flex: none;
  width: 92px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  padding: 0;
  border: 1.5px solid #ff4fb4;
  background: rgba(255, 79, 180, 0.12);
  color: #ff8fd6;
  font-size: 13px;
  line-height: 1.2;
  white-space: nowrap;
}
svg {
  width: 26px;
  height: 26px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
/* Low phones: the map needs the height. */
@media (max-height: 580px) {
  .start {
    min-height: 52px;
  }
}
</style>
