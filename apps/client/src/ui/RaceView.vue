<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { RaceSetup } from '@nightlane/shared';
import { playerColor } from '../game/colors.ts';
import { NetGame, type NetHudState } from '../game/netGame.ts';
import { isFirstRace, type Session } from '../net/session.ts';
import NetHud from './NetHud.vue';
import PauseView from './PauseView.vue';
import { trackShot } from './trackShot.ts';

const props = defineProps<{ session: Session; race: RaceSetup; you: string; stats: boolean }>();

const host = ref<HTMLDivElement | null>(null);
const hud = shallowRef<NetHudState | null>(null);
let game: NetGame | null = null;
/** The first race on this device: the countdown shows how to drive. */
const firstRace = isFirstRace();

onMounted(async () => {
  trackShot.value = null;
  if (!host.value) return;
  game = new NetGame(props.session, props.race, props.you);
  game.onHud = (state) => {
    hud.value = state;
  };
  await game.mount(host.value);
  // For tests in the browser console.
  (window as { nightlane?: NetGame }).nightlane = game;
});

const finishing = computed(() => props.session.state.finishing);
/** The race stands for a pause, or this device has no connection. */
const paused = computed(() => !finishing.value && (props.session.state.pause !== null || props.session.state.status !== 'open'));
/** All cars in the finish, or the time after the first finish ran out. */
const allIn = computed(() => props.session.state.result?.rows.every((r) => r.place > 0) ?? true);
/** The winner, on all devices while the light wave goes over the table. */
const winner = computed(() => props.session.state.result?.rows.find((r) => r.place === 1) ?? null);

watch(finishing, (on) => {
  if (on) game?.end(props.session.state.result);
});

onBeforeUnmount(() => {
  // The result shows the track of this device dim in the background (KONZEPT.md, section 5, step 7).
  trackShot.value = game?.trackPicture() ?? null;
  // In the fade to the result, the old screen stays a short time on the page
  // (NetApp.vue). The track runs until the screen is gone, so it does not go black.
  const g = game;
  game = null;
  const el = host.value;
  const end = (): void => {
    if (el?.isConnected) window.setTimeout(end, 100);
    else g?.destroy();
  };
  end();
});
</script>

<template>
  <div ref="host" class="stage" />
  <NetHud v-if="hud && !paused" :hud="hud" :stats="stats" :first-race="firstRace" :grand-prix="race.grandPrix" />
  <PauseView v-if="paused" :session="session" />
  <div v-if="finishing" class="finish">
    <div class="big">FINISH</div>
    <div v-if="winner" class="winner" :style="{ color: playerColor(winner.color) }"><span class="name">{{ winner.name }}</span> gewinnt</div>
    <div v-if="!allIn" class="small">Die Zeit ist um</div>
  </div>
</template>

<style scoped>
.stage {
  position: fixed;
  inset: 0;
  touch-action: none;
}

.finish {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  background: radial-gradient(ellipse at center, rgba(5, 8, 15, 0.55), rgba(5, 8, 15, 0) 70%);
  animation: finish-in 0.5s ease-out;
}

.finish .big {
  font: italic 900 clamp(48px, 18vw, 140px) / 1 system-ui, sans-serif;
  letter-spacing: 0.04em;
  color: #fff;
  text-shadow:
    0 0 18px rgba(255, 255, 255, 0.6),
    0 0 42px rgba(120, 180, 255, 0.5);
}

.finish .winner {
  display: flex;
  justify-content: center;
  box-sizing: border-box;
  max-width: 100%;
  margin-top: 8px;
  padding: 0 20px;
  font: 800 24px/1.2 system-ui, sans-serif;
  white-space: pre;
}

.finish .name {
  overflow: hidden;
  text-overflow: ellipsis;
}

.finish .small {
  margin-top: 10px;
  font: 600 16px system-ui, sans-serif;
  color: #cbd5e1;
}

@keyframes finish-in {
  from {
    opacity: 0;
    transform: scale(1.3);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}
</style>
