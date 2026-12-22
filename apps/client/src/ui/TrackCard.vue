<script setup lang="ts">
import { computed } from 'vue';
import type { LobbyPlan } from '@nightlane/shared';
import { DIFFICULTY_NAMES } from './difficulty.ts';
import LapPicker from './LapPicker.vue';
import TrackStrip from './TrackStrip.vue';

/**
 * Card around the map of the lobby with all that belongs to the track
 * (KONZEPT.md, section 8.5): the difficulty on the upper frame, the number of
 * laps at the top left, the pen for the track settings at the top right and,
 * for the host, all tracks as small pictures below the map. The map is in the slot.
 */
const props = defineProps<{
  plan: LobbyPlan;
  laps: number;
  /** This player is the host: with buttons for the laps and with the pen. */
  editable: boolean;
  /** Show the small pictures of all tracks. */
  strip: boolean;
}>();
const emit = defineEmits<{ laps: [laps: number]; edit: []; track: [index: number] }>();

const difficulty = computed(() => (props.plan.ok ? (props.plan.choices[props.plan.variant]?.difficulty ?? null) : null));
</script>

<template>
  <div class="track-card" :class="{ strips: strip }">
    <span v-if="difficulty" class="difficulty" :class="difficulty" title="Schwierigkeit der Strecke">{{ DIFFICULTY_NAMES[difficulty] }}</span>
    <div class="head">
      <LapPicker :laps="laps" :editable="editable" @choose="emit('laps', $event)" />
      <button v-if="editable" class="edit" aria-label="Strecke einstellen" title="Strecke einstellen" @click="emit('edit')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16 5l3 3L8 19z" /></svg>
      </button>
    </div>
    <div class="view"><slot /></div>
    <TrackStrip v-if="strip" class="choices" :choices="plan.choices" :chosen="plan.variant" @choose="emit('track', $event)" />
  </div>
</template>

<style scoped>
.track-card {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  /* Space for the upper half of the difficulty. */
  margin-top: 8px;
  padding: 14px 0 10px;
  border: 1.5px solid #26324d;
  border-radius: 16px;
  background: #0a1020;
}
/* On the frame of the card: one half is in the card, the other half is out of it. */
.difficulty {
  position: absolute;
  z-index: 1;
  left: 50%;
  /* The middle of the frame line, not its inner edge. */
  top: -0.75px;
  transform: translate(-50%, -50%);
  padding: 2px 11px;
  border: 1.5px solid currentColor;
  border-radius: 999px;
  background: #0a1020;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.25;
}
.difficulty.easy {
  color: #5fe08a;
}
.difficulty.medium {
  color: #ffc53d;
}
.difficulty.hard {
  color: #ff7a6e;
}
.head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 10px 0 12px;
}
.edit {
  position: relative;
  flex: none;
  width: 34px;
  height: 34px;
  padding: 7px;
  border: 1.5px solid #46536f;
  border-radius: 50%;
  background: none;
  color: #c3cde3;
  cursor: pointer;
}
/* The area for the finger is larger than the button. */
.edit::before {
  content: '';
  position: absolute;
  inset: -7px;
  border-radius: 50%;
}
.edit:active {
  background: #1b2742;
}
.edit svg {
  display: block;
  width: 100%;
  height: 100%;
}
.edit path {
  fill: none;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.view {
  flex: 1;
  min-height: 0;
  display: flex;
  padding: 0 12px;
  /* A swipe moves the map out of the card. */
  overflow: hidden;
}
.choices {
  flex: none;
  padding: 0 12px;
}

/* Phone across: the pictures are a column at the left, so the map keeps its height. */
@media (orientation: landscape) and (max-height: 560px) {
  .track-card.strips {
    display: grid;
    grid-template: auto minmax(0, 1fr) / auto minmax(0, 1fr);
    gap: 8px 0;
  }
  .strips .head {
    grid-area: 1 / 1 / 2 / 3;
  }
  .strips .view {
    grid-area: 2 / 2;
  }
  .strips .choices {
    grid-area: 2 / 1;
    flex-direction: column;
    /* Down to the frame of the card: a picture that ends there shows that the strip goes on. */
    margin-bottom: -10px;
    padding: 0 0 10px 12px;
    overflow: hidden auto;
  }
}
</style>
