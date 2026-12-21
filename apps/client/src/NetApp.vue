<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { fullscreenAtFirstTap } from './net/fullscreen.ts';
import { Session } from './net/session.ts';
import { WakeLock } from './net/wakeLock.ts';
import LobbyView from './ui/LobbyView.vue';
import RaceView from './ui/RaceView.vue';
import ResultView from './ui/ResultView.vue';
import FullscreenButton from './ui/FullscreenButton.vue';
import SoundButton from './ui/SoundButton.vue';
import StartScreen from './ui/StartScreen.vue';

/**
 * URL options:
 *   ?room=CODE  join this room
 *   ?lag=80     artificial network delay in ms, with jitter (test for the rollback)
 *   ?stats      overlay with clock offset, ping, rollbacks and hash checks
 *   ?mmpx=0.15  size of a CSS pixel in mm (default 0.16)
 */
const query = new URLSearchParams(window.location.search);
const lag = Math.max(0, Number.parseInt(query.get('lag') ?? '0', 10) || 0);
const stats = query.has('stats');
/**
 * Room code from the link (QR code, "Einladen", reload in a room). The start
 * screen joins this room at once. After "Verlassen", the code is empty. Then
 * the start screen stays and does not join the same room again.
 */
const linkCode = ref(query.get('room') ?? '');

const session = shallowRef<Session | null>(null);
/** The screen stays on from the lobby to the result. */
const wakeLock = new WakeLock();

function enter(code: string, name: string): void {
  session.value?.stop();
  const url = new URL(window.location.href);
  url.searchParams.set('room', code);
  window.history.replaceState(null, '', url);
  const s = new Session(code, name, lag);
  s.start();
  session.value = s;
  wakeLock.start();
}

function leave(): void {
  wakeLock.stop();
  session.value?.stop();
  session.value = null;
  linkCode.value = '';
  const url = new URL(window.location.href);
  url.searchParams.delete('room');
  window.history.replaceState(null, '', url);
}

const state = computed(() => session.value?.state ?? null);
/**
 * Sound button in the corner of the start screen and the result. The lobby has
 * its own in the row of buttons. The race screen is the gas pedal, so it has none.
 */
const soundCorner = computed(() => !state.value || (!(state.value.race && state.value.you) && !!state.value.result));

// The game starts in full screen: at the first tap, where the browser allows it.
const stopFullscreen = fullscreenAtFirstTap();

onBeforeUnmount(() => {
  stopFullscreen();
  wakeLock.stop();
  session.value?.stop();
});
</script>

<template>
  <StartScreen v-if="!session || !state" :initial-code="linkCode" @enter="enter" />
  <template v-else>
    <RaceView v-if="state.race && state.you" :key="state.race.raceId" :session="session" :race="state.race" :you="state.you" :stats="stats" />
    <ResultView v-else-if="state.result" :session="session" />
    <LobbyView v-else :session="session" @leave="leave" />
    <div v-if="state.status !== 'open'" class="status">{{ state.status === 'connecting' ? 'Verbinde …' : 'Verbindung weg, versuche es wieder …' }}</div>
    <div v-if="state.error" class="error">{{ state.error }}</div>
  </template>
  <SoundButton v-if="soundCorner" />
  <FullscreenButton v-if="soundCorner" />
</template>

<style scoped>
.status,
.error {
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  bottom: max(16px, env(safe-area-inset-bottom));
  background: var(--panel);
  border: 1px solid var(--line);
  padding: 8px 14px;
  border-radius: 10px;
  font-size: 14px;
  z-index: 20;
}
.error {
  bottom: auto;
  top: max(16px, env(safe-area-inset-top));
  border-color: #ff6b3d;
}
</style>
