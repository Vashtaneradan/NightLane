<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { DEFAULT_PARAMS, type PhysicsParams } from '@nightlane/shared';
import { Game, type HudState } from './game/game.ts';
import DebugPanel from './ui/DebugPanel.vue';
import Hud from './ui/Hud.vue';
import { clearParams, loadParams, saveParams } from './ui/params.ts';

/**
 * URL options:
 *   ?debug     debug mode with one car
 *   ?debug=N   debug mode with N cars (1 to 6), gas with the keys 1 to N
 *   ?scale=mm  track in real size (0.16 mm per CSS pixel), the camera follows car 1
 */
const query = new URLSearchParams(window.location.search);
const debug = query.has('debug');
const requested = Number.parseInt(query.get('debug') ?? '', 10);
const realScale = query.get('scale') === 'mm';
const carCount = debug && Number.isFinite(requested) ? Math.min(6, Math.max(1, requested)) : 1;

const host = ref<HTMLDivElement | null>(null);
const hud = shallowRef<HudState | null>(null);
const params = ref<PhysicsParams>(debug ? loadParams() : { ...DEFAULT_PARAMS });
const panelOpen = ref(debug);
let game: Game | null = null;

function onParam(key: keyof PhysicsParams, value: number): void {
  params.value = { ...params.value, [key]: value };
  game?.setParam(key, value);
  saveParams(params.value);
}

function onDefaults(): void {
  params.value = { ...DEFAULT_PARAMS };
  game?.setParams(params.value);
  clearParams();
}

function onKey(e: KeyboardEvent): void {
  if (debug && e.code === 'KeyH' && !e.repeat) panelOpen.value = !panelOpen.value;
}

onMounted(async () => {
  if (!host.value) return;
  game = new Game({ carCount, debug, realScale, params: params.value });
  game.onHud = (state) => {
    hud.value = state;
  };
  await game.mount(host.value);
  window.addEventListener('keydown', onKey);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  game?.destroy();
});
</script>

<template>
  <div ref="host" class="stage" />
  <Hud v-if="hud" :hud="hud" :debug="debug" />
  <DebugPanel
    v-if="debug && panelOpen && hud"
    :hud="hud"
    :params="params"
    @param="onParam"
    @defaults="onDefaults"
    @restart="game?.reset()"
    @close="panelOpen = false"
  />
</template>

<style scoped>
.stage {
  position: fixed;
  inset: 0;
  touch-action: none;
}
</style>
