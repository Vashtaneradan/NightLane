<script setup lang="ts">
import { onBeforeUnmount, shallowRef } from 'vue';
import { canAddToHomeScreen, fullscreenSupported, isFullscreen, onFullscreenChange, toggleFullscreen } from '../net/fullscreen.ts';

/**
 * Full screen on or off (KONZEPT.md, section 9). In the top right corner next
 * to the sound button, or with `row` as a row with text in the menu of the
 * lobby. On an iPhone the button shows how to add the page to the home screen.
 * Without support, and in a web app from the home screen, there is no button.
 */
defineProps<{ row?: boolean }>();
const supported = fullscreenSupported();
const homeScreen = !supported && canAddToHomeScreen();
const full = shallowRef(isFullscreen());
const hint = shallowRef(false);
const stop = onFullscreenChange(() => (full.value = isFullscreen()));
onBeforeUnmount(stop);

function click(): void {
  if (homeScreen) hint.value = true;
  else void toggleFullscreen();
}
</script>

<template>
  <button
    v-if="supported || homeScreen"
    :class="row ? 'row' : 'full'"
    :aria-label="full ? 'Vollbild beenden' : 'Vollbild'"
    :title="full ? 'Vollbild beenden' : 'Vollbild'"
    @click="click"
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path v-if="full" d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
      <path v-else d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </svg>
    <template v-if="row">
      <span class="text">Vollbild</span>
      <span v-if="supported" class="state">{{ full ? 'an' : 'aus' }}</span>
    </template>
  </button>
  <div v-if="hint" class="hint" @click="hint = false">
    <div class="box">
      <strong>Vollbild auf dem iPhone</strong>
      <p>Tippe unten auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Öffne NightLane danach über das neue Symbol: Dann gibt es keine Adresszeile.</p>
      <button class="small">OK</button>
    </div>
  </div>
</template>

<style scoped>
.full {
  position: fixed;
  top: max(6px, env(safe-area-inset-top));
  right: calc(max(6px, env(safe-area-inset-right)) + 44px);
  z-index: 15;
  width: 36px;
  height: 36px;
  padding: 7px;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: rgba(10, 15, 28, 0.7);
  color: var(--text);
  cursor: pointer;
}
svg {
  display: block;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.hint {
  position: fixed;
  inset: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(3, 5, 10, 0.85);
}
.box {
  max-width: 320px;
  padding: 18px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--panel);
  text-align: center;
}
.box p {
  margin: 10px 0 14px;
  line-height: 1.4;
}
.box button {
  font: inherit;
  color: var(--text);
  background: #16203a;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 8px 18px;
}
</style>
