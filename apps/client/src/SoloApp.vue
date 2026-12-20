<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import {
  DEFAULT_BEZEL_MM,
  DEFAULT_MM_PER_PX,
  MAX_BEZEL_MM,
  DEFAULT_PARAMS,
  layoutFor,
  planTrack,
  MAX_DEVICES,
  type DeviceSetup,
  type PhysicsParams,
  type TileRect,
  type TrackDef,
} from '@nightlane/shared';
import { Game, type HudState } from './game/game.ts';
import DebugPanel from './ui/DebugPanel.vue';
import Hud from './ui/Hud.vue';
import { clearGliders, clearParams, defaultGliders, loadGliders, loadParams, saveGliders, saveParams, type GliderTuning } from './ui/params.ts';

/**
 * URL options:
 *   ?debug     debug mode with one car
 *   ?debug=N   debug mode with N cars (1 to 6), gas with the keys 1 to N
 *   ?scale=mm  track in real size (0.16 mm per CSS pixel), the camera follows car 1
 *   ?gleiter=7,8,9  gliders for car 1, 2, 3 … by their number in KONZEPT.md, section 8.8
 *   ?devices=N virtual line of N phones (2 to 6) with the track of the multiplayer mode.
 *              Also sets N cars when ?debug has no number. More options:
 *              &px=390x844 viewport of each phone in CSS pixels (portrait)
 *              &mm=0.16    mm per CSS pixel
 *              &variant=K  track K of the tracks that fit (key V shows the next track)
 *              &template=two  template "Zwei Linien" instead of "Eine Linie"
 *              &gap=5      gap between two screens in mm (the frames of both devices)
 */
const query = new URLSearchParams(window.location.search);
const debug = query.has('debug');
const requested = Number.parseInt(query.get('debug') ?? '', 10);
const realScale = query.get('scale') === 'mm';
const deviceCount = Math.min(MAX_DEVICES, Math.max(0, Number.parseInt(query.get('devices') ?? '0', 10) || 0));
const carCount = Math.min(
  6,
  Math.max(1, debug && Number.isFinite(requested) ? requested : deviceCount > 1 ? deviceCount : 1),
);
const variant = Math.max(0, Number.parseInt(query.get('variant') ?? '0', 10) || 0);
const gapParam = Number.parseFloat(query.get('gap') ?? '');
/** Gap between two virtual screens in mm: the frames of both devices (KONZEPT.md, section 6.4). */
const gapMm = Number.isFinite(gapParam) && gapParam >= 0 && gapParam <= 2 * MAX_BEZEL_MM ? gapParam : 2 * DEFAULT_BEZEL_MM;
const vehicles = (query.get('gleiter') ?? '')
  .split(',')
  .map((n) => Number.parseInt(n, 10) - 1)
  .filter((n) => Number.isInteger(n) && n >= 0);

/** Track and tiles of the virtual device line, or the reason why no track fits. */
function virtualLine(): { track: TrackDef; tiles: TileRect[]; label: string } | { error: string } | null {
  if (deviceCount < 2) return null;
  const px = /^(\d+)x(\d+)$/.exec(query.get('px') ?? '');
  const widthPx = px ? Number(px[1]) : 390;
  const heightPx = px ? Number(px[2]) : 844;
  const mmPerPx = Number.parseFloat(query.get('mm') ?? '') || DEFAULT_MM_PER_PX;
  const devices: DeviceSetup[] = Array.from({ length: deviceCount }, (_, tile) => ({
    tile,
    rotation: 0,
    widthPx,
    heightPx,
    mmPerPx,
    bezelMm: gapMm / 2,
  }));
  const template = query.get('template') === 'two' ? 'twoLines' : 'line';
  const tiles = layoutFor(template, devices);
  const plan = planTrack(template, tiles, carCount, variant);
  if (!plan.ok) return { error: plan.reason };
  const cm = Math.round(plan.track.segments.reduce((sum, s) => sum + s.length, 0) / 10);
  return {
    track: plan.track,
    tiles,
    label: `${deviceCount} Geräte · ${widthPx}×${heightPx} px · Abstand ${gapMm} mm · Strecke ${plan.variant + 1} von ${plan.variants} · ${cm} cm · V: nächste Strecke`,
  };
}
const line = virtualLine();

const host = ref<HTMLDivElement | null>(null);
const hud = shallowRef<HudState | null>(null);
const params = ref<PhysicsParams>(debug ? loadParams() : { ...DEFAULT_PARAMS });
/** Glider properties (KONZEPT.md, section 8.9). Only the debug mode keeps tuned values. */
const gliders = ref<GliderTuning>(debug ? loadGliders() : defaultGliders());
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
  gliders.value = defaultGliders();
  game?.setGliders(gliders.value.stats);
  clearGliders();
}

function onGliders(next: GliderTuning): void {
  gliders.value = next;
  game?.setGliders(next.on ? next.stats : null);
  saveGliders(next);
}

/** New gap between the virtual devices: the page loads again with the new layout and track. */
function onGap(mm: number): void {
  const url = new URL(window.location.href);
  url.searchParams.set('gap', String(mm));
  window.location.href = url.toString();
}

function onKey(e: KeyboardEvent): void {
  if (debug && e.code === 'KeyH' && !e.repeat) panelOpen.value = !panelOpen.value;
  if (line && e.code === 'KeyV' && !e.repeat) {
    const url = new URL(window.location.href);
    url.searchParams.set('variant', String(variant + 1));
    window.location.href = url.toString();
  }
}

onMounted(async () => {
  if (!host.value) return;
  if (line && 'error' in line) return;
  game = new Game({
    carCount,
    debug,
    realScale,
    params: params.value,
    gliders: gliders.value.on ? gliders.value.stats : null,
    track: line?.track,
    devices: line?.tiles,
    vehicles: vehicles.length > 0 ? vehicles : undefined,
  });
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
  <div v-if="line" class="line-info">{{ 'error' in line ? line.error : line.label }}</div>
  <Hud v-if="hud" :hud="hud" :debug="debug" />
  <DebugPanel
    v-if="debug && panelOpen && hud"
    :hud="hud"
    :params="params"
    :gliders="gliders"
    :own-vehicle="vehicles[0] ?? 0"
    :gap="line ? gapMm : null"
    @param="onParam"
    @gliders="onGliders"
    @gap="onGap"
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

.line-info {
  position: fixed;
  left: 50%;
  bottom: 10px;
  transform: translateX(-50%);
  padding: 4px 10px;
  border-radius: 6px;
  background: rgba(5, 8, 15, 0.75);
  color: #cbd5e1;
  font: 12px system-ui, sans-serif;
  pointer-events: none;
}
</style>
