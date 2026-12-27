<script setup lang="ts">
import type { PlayerInfo } from '@nightlane/shared';
import { computed } from 'vue';
import { playerColor, playerColorAlpha } from '../game/colors.ts';
import GliderIcon from './GliderIcon.vue';

/** The own player in the lobby: the name on a plate at the top edge, the glider below it (KONZEPT.md, section 8.5). */
const props = defineProps<{ me: PlayerInfo }>();
const emit = defineEmits<{ name: []; glider: [] }>();

const color = computed(() => playerColor(props.me.color));
const colors = computed(() => ({
  '--c': color.value,
  '--bg': playerColorAlpha(props.me.color, 0.14),
  '--ring': playerColorAlpha(props.me.color, 0.75),
  '--soft': playerColorAlpha(props.me.color, 0.26),
}));
/** A long name is a little smaller, so it fits on the plate also on a small phone. */
const size = computed(() => `${Math.min(21, 290 / props.me.name.length)}px`);
</script>

<template>
  <div class="player" :style="colors">
    <button class="plate" title="Namen ändern" @click="emit('name')">
      <b :style="{ fontSize: size }">{{ me.name }}</b>
      <svg viewBox="0 0 24 24" role="img" aria-label="Namen ändern"><path d="M4 20l1-4L16 5l3 3L8 19z" /></svg>
    </button>
    <button class="change" @click="emit('glider')">
      <GliderIcon :vehicle="me.vehicle" :color="color" />
      <span>Gleiter wechseln</span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h14l-4-4M20 15H6l4 4" /></svg>
    </button>
  </div>
</template>

<style scoped>
/* The plate is half on the card and half above it. */
.player {
  position: relative;
  display: flex;
  justify-content: center;
  padding-top: 23px;
}
button {
  display: flex;
  align-items: center;
  color: var(--text);
  font: inherit;
  cursor: pointer;
}
button > svg {
  flex: none;
  width: 22px;
  height: 22px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.plate {
  position: absolute;
  z-index: 1;
  top: 0;
  max-width: calc(100% - 32px);
  height: 46px;
  gap: 10px;
  padding: 0 18px 0 20px;
  border: 2px solid var(--c);
  border-radius: 999px;
  background: #0a1626;
}
.plate b {
  min-width: 0;
  overflow: hidden;
  font-weight: 800;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--c);
}
.plate > svg {
  width: 20px;
  height: 20px;
}
.change {
  flex: 1;
  min-width: 0;
  height: 82px;
  gap: 12px;
  padding: 20px 16px 0;
  border: 1.5px solid var(--ring);
  border-radius: 16px;
  background: var(--bg);
  font-size: 15px;
  font-weight: 600;
}
.change .glider {
  flex: none;
  width: 80px;
  height: 40px;
  fill: initial;
  stroke: none;
  filter: drop-shadow(0 0 6px var(--ring));
}
.change span {
  margin-right: auto;
  white-space: nowrap;
}
.plate:active {
  background: #142a44;
}
.change:active {
  background: var(--soft);
}
/* Phone across: less width, and maybe very little height. */
@media (orientation: landscape) and (max-height: 560px) {
  .change .glider {
    width: 68px;
    height: 34px;
  }
}
@media (orientation: landscape) and (max-height: 380px) {
  .change {
    height: 70px;
    padding-top: 18px;
  }
}
</style>
