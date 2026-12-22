<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { fullscreenAtFirstTap } from './net/fullscreen.ts';
import { Session } from './net/session.ts';
import { WakeLock } from './net/wakeLock.ts';
import LobbyView from './ui/LobbyView.vue';
import RaceView from './ui/RaceView.vue';
import ResultView from './ui/ResultView.vue';
import FullscreenButton from './ui/FullscreenButton.vue';
import GliderSwoosh from './ui/GliderSwoosh.vue';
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

/** The screen in the room: one race, the result or the lobby. */
const screen = computed(() => {
  const s = state.value;
  if (!s) return '';
  if (s.race && s.you) return `race-${s.race.raceId}`;
  return s.result ? 'result' : 'lobby';
});

/**
 * When a race starts and when the result follows the race, the logo gliders swoosh
 * over the screen and the new screen fades in while they pass (KONZEPT.md, section 8.5).
 * The watcher runs before the screens change, so the hooks below know about the fade.
 */
const swoosh = ref<InstanceType<typeof GliderSwoosh>>();
interface Fade {
  /** Start and length of the fade in ms after the start of the flight. */
  fadeAt: number;
  fadeMs: number;
  /** Resolves when the new screen covers the old one. */
  covered: Promise<void>;
  cover: () => void;
}
let fade: Fade | null = null;
watch(screen, (to, from) => {
  fade = null;
  if (!from || !to) return;
  if (!to.startsWith('race-') && !(from.startsWith('race-') && to === 'result')) return;
  const timing = swoosh.value?.play();
  if (!timing) return;
  let cover = (): void => {};
  const covered = new Promise<void>((resolve) => (cover = resolve));
  fade = { ...timing, covered, cover };
});

/** The new screen lies on top of the old one and fades in. */
function fadeIn(el: Element, done: () => void): void {
  const f = fade;
  if (!f) return done();
  const e = el as HTMLElement;
  e.style.position = 'relative';
  e.style.zIndex = '1';
  const a = e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: f.fadeMs, delay: f.fadeAt, easing: 'ease-in-out', fill: 'backwards' });
  const end = (): void => {
    // A screen that leaves again during its fade keeps the styles of stayUnder.
    if (e.style.position === 'relative') {
      e.style.position = '';
      e.style.zIndex = '';
    }
    f.cover();
    done();
  };
  a.finished.then(end, end);
}

/**
 * The old screen stays in place until the new one covers it. A long first frame of
 * the new screen (the race loads its graphics) delays the fade, so this waits for
 * the fade and not for a fixed time. The timer is only a fallback.
 */
function stayUnder(el: Element, done: () => void): void {
  const f = fade;
  if (!f) return done();
  const e = el as HTMLElement;
  // A screen that is still in its own fade shows at once in full.
  for (const a of e.getAnimations()) a.finish();
  e.style.position = 'fixed';
  e.style.inset = '0';
  e.style.zIndex = '0';
  const fallback = window.setTimeout(done, f.fadeAt + f.fadeMs + 3000);
  void f.covered.then(() => {
    window.clearTimeout(fallback);
    done();
  });
}

/**
 * Sound button in the corner of the start screen and the result. The lobby has
 * its own in the menu. The race screen is the gas pedal, so it has none.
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
    <Transition :css="false" @enter="fadeIn" @leave="stayUnder">
      <div :key="screen" class="screen">
        <RaceView v-if="state.race && state.you" :session="session" :race="state.race" :you="state.you" :stats="stats" />
        <ResultView v-else-if="state.result" :session="session" @leave="leave" />
        <LobbyView v-else :session="session" @leave="leave" />
      </div>
    </Transition>
    <div v-if="state.status !== 'open'" class="status">{{ state.status === 'connecting' ? 'Verbinde …' : 'Verbindung weg, versuche es wieder …' }}</div>
    <div v-if="state.error" class="error">{{ state.error }}</div>
  </template>
  <SoundButton v-if="soundCorner" />
  <FullscreenButton v-if="soundCorner" />
  <GliderSwoosh ref="swoosh" />
</template>

<style scoped>
.screen {
  height: 100%;
}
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
