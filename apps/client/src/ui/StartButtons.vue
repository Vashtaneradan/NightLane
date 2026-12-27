<script setup lang="ts">
import { computed } from 'vue';
import type { LobbyPlan } from '@nightlane/shared';
import TrackPicture from './TrackPicture.vue';

/**
 * Start of the host (KONZEPT.md, section 8.5): one button in two parts, a
 * single race on the chosen track or a Grand Prix. Each part shows its tracks.
 * A Grand Prix needs a second player and a second track. Without them, there
 * is only the single race.
 */
const props = defineProps<{ plan: LobbyPlan | null; players: number }>();
const emit = defineEmits<{ start: [grandPrix: boolean] }>();

const ok = computed(() => props.plan?.ok === true);
const chosen = computed(() => props.plan?.choices[props.plan.variant]);
const tracks = computed(() => (props.plan?.grandPrix ?? []).flatMap((i) => props.plan?.choices[i] ?? []));
/** While no track fits, the two parts stay, so the lobby does not change its shape. */
const split = computed(() => props.players > 1 && (!ok.value || tracks.value.length > 1));
</script>

<template>
  <div v-if="split" class="split">
    <button class="single" data-sound="confirm" :disabled="!ok" @click="emit('start', false)">
      <span v-if="chosen" class="tracks"><TrackPicture :picture="chosen.picture" /></span>
      Einzelrennen
    </button>
    <button class="grand-prix" data-sound="confirm" :disabled="!ok" @click="emit('start', true)">
      <span v-if="ok" class="tracks"><TrackPicture v-for="(t, k) in tracks" :key="k" :picture="t.picture" /></span>
      Grand Prix
    </button>
  </div>
  <button v-else class="whole" data-sound="confirm" :disabled="!ok" @click="emit('start', false)">Rennen starten</button>
</template>

<style scoped>
button {
  margin: 0;
  border: none;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
button:disabled {
  opacity: 0.45;
  cursor: default;
}
button:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: -5px;
}
/* The root element also has the styles for a button in the lobby. This selector is stronger. */
button.whole {
  flex: none;
  min-height: 52px;
  border: none;
  border-radius: 14px;
  background: #3fe6d8;
  color: #04211f;
  font-size: 18px;
  font-weight: 700;
}
/* The two colors of the logo, with a slanted gap between them. */
.split {
  --cut: 18px;
  --gap: 4px;
  flex: none;
  display: flex;
  height: 62px;
}
.split button {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 0;
  font-size: 16px;
  line-height: 1.1;
  white-space: nowrap;
}
.split button:active {
  filter: brightness(1.12);
}
.split .single {
  margin-right: calc((var(--gap) - var(--cut)) / 2);
  padding-right: 14px;
  border-radius: 16px 0 0 16px;
  clip-path: polygon(0 0, 100% 0, calc(100% - var(--cut)) 100%, 0 100%);
  background: #3fe6d8;
  color: #04211f;
}
.split .grand-prix {
  margin-left: calc((var(--gap) - var(--cut)) / 2);
  padding-left: 14px;
  border-radius: 0 16px 16px 0;
  clip-path: polygon(var(--cut) 0, 100% 0, 100% 100%, 0 100%);
  background: #ff4fb4;
  color: #2a0419;
}
.tracks {
  display: flex;
  gap: 7px;
}
.tracks > * {
  --track-line: 2.2;
  width: 24px;
  height: 24px;
}
/* Low phones: the map needs the height. */
@media (max-height: 580px) {
  .split {
    height: 54px;
  }
  .split button {
    gap: 2px;
  }
  .tracks > * {
    width: 22px;
    height: 22px;
  }
}
</style>
