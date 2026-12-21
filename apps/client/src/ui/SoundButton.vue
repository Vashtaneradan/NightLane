<script setup lang="ts">
import { onBeforeUnmount, shallowRef } from 'vue';
import { sound } from '../audio/engine.ts';

/**
 * Sound on or off. Fixed in the top right corner of the start screen and the
 * result, or with `row` as a row with text in the menu of the lobby.
 */
defineProps<{ row?: boolean }>();
const enabled = shallowRef(sound.settings.enabled);
const stop = sound.subscribe(() => (enabled.value = sound.settings.enabled));
onBeforeUnmount(stop);

function toggle(): void {
  sound.update({ enabled: !sound.settings.enabled });
}
</script>

<template>
  <button :class="[row ? 'row' : 'sound', { off: !enabled }]" :aria-label="enabled ? 'Ton ausschalten' : 'Ton einschalten'" :title="enabled ? 'Ton aus' : 'Ton an'" @click="toggle">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 9h4l5-4v14l-5-4H4z" />
      <template v-if="enabled">
        <path class="wave" d="M16 9.5a3.5 3.5 0 0 1 0 5" />
        <path class="wave" d="M18.5 7a7 7 0 0 1 0 10" />
      </template>
      <path v-else class="wave" d="M16.5 9.5l5 5m0-5l-5 5" />
    </svg>
    <template v-if="row">
      <span class="text">Ton</span>
      <span class="state">{{ enabled ? 'an' : 'aus' }}</span>
    </template>
  </button>
</template>

<style scoped>
.sound {
  position: fixed;
  top: max(6px, env(safe-area-inset-top));
  right: max(6px, env(safe-area-inset-right));
  z-index: 15;
  width: 36px;
  height: 36px;
  padding: 6px;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: rgba(10, 15, 28, 0.7);
  color: var(--text);
  cursor: pointer;
}
.sound.off {
  color: var(--muted);
}
svg {
  display: block;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
svg path:first-child {
  fill: currentColor;
}
</style>
