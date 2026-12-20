<script setup lang="ts">
import { computed, ref } from 'vue';
import { DEFAULT_PARAMS, PARAM_INFO, type PhysicsParams } from '@nightlane/shared';
import type { HudState } from '../game/game.ts';
import SoundControls from './SoundControls.vue';

const props = defineProps<{ hud: HudState; params: PhysicsParams; gap?: number | null }>();
const emit = defineEmits<{
  param: [key: keyof PhysicsParams, value: number];
  gap: [mm: number];
  defaults: [];
  restart: [];
  close: [];
}>();

const keys = Object.keys(PARAM_INFO) as (keyof PhysicsParams)[];
const copied = ref(false);
const me = computed(() => props.hud.cars[0]);

/** Curve speed for a radius in mm with the current grip limit. */
function curveSpeed(radius: number): number {
  return Math.sqrt(props.params.grip * radius);
}

const topSpeed = computed(() => {
  const p = props.params;
  return p.motorAccel / (p.motorAccel / p.maxSpeed + p.rollDrag);
});

async function copy(): Promise<void> {
  const json = JSON.stringify(props.params, null, 2);
  try {
    await navigator.clipboard.writeText(json);
  } catch {
    window.prompt('Werte kopieren:', json);
  }
  copied.value = true;
  setTimeout(() => (copied.value = false), 1500);
}

/** Give the keyboard back to the game after a slider or button is used. */
function releaseFocus(): void {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el.closest('.panel')) el.blur();
}

function changed(key: keyof PhysicsParams): boolean {
  return props.params[key] !== DEFAULT_PARAMS[key];
}
</script>

<template>
  <aside class="panel" @pointerdown.stop @pointerup="releaseFocus" @change="releaseFocus">
    <header>
      <strong>Debug</strong>
      <button class="x" title="Schließen (H)" @click="emit('close')">✕</button>
    </header>

    <dl class="stats">
      <dt>Tick</dt>
      <dd>{{ hud.tick }}</dd>
      <dt>FPS</dt>
      <dd>{{ hud.fps }}</dd>
      <dt>Hash</dt>
      <dd>{{ hud.hash }}</dd>
      <dt>Modus</dt>
      <dd>{{ hud.paused ? 'Pause' : hud.slowMotion ? 'Zeitlupe ¼' : 'normal' }}{{ hud.bots ? ' · Bots' : '' }}</dd>
    </dl>

    <dl v-if="me" class="stats">
      <dt>Auto 1 v</dt>
      <dd>{{ me.v.toFixed(0) }} mm/s</dd>
      <dt>Querlast</dt>
      <dd :class="{ hot: me.load > 1 }">{{ (me.load * 100).toFixed(0) }} %</dd>
      <dt>Rutschen</dt>
      <dd>{{ (me.slip * 100).toFixed(0) }} %</dd>
      <dt>Haftgrenze</dt>
      <dd>{{ me.grip.toFixed(0) }} mm/s² (Hilfe {{ (me.assist * 100).toFixed(0) }} %)</dd>
      <dt>Gas</dt>
      <dd>{{ me.gas ? 'an' : 'aus' }}{{ me.crashed ? ' · Abflug' : '' }}</dd>
    </dl>

    <section v-if="gap !== null && gap !== undefined" class="tuning">
      <label :class="{ changed: gap !== 5 }">
        <span>Abstand zwischen Geräten</span>
        <input type="range" min="0" max="20" step="0.5" :value="gap" @change="emit('gap', Number(($event.target as HTMLInputElement).value))" />
        <output>{{ gap }} mm</output>
      </label>
    </section>

    <section class="tuning">
      <label v-for="key in keys" :key="key" :class="{ changed: changed(key) }">
        <span>{{ PARAM_INFO[key].label }}</span>
        <input
          type="range"
          :min="PARAM_INFO[key].min"
          :max="PARAM_INFO[key].max"
          :step="PARAM_INFO[key].step"
          :value="params[key]"
          @input="emit('param', key, Number(($event.target as HTMLInputElement).value))"
        />
        <output>{{ params[key] }}</output>
      </label>
    </section>

    <p class="derived">
      Endgeschw. {{ topSpeed.toFixed(0) }} mm/s · Kurve R 60: {{ curveSpeed(60).toFixed(0) }} · R 35: {{ curveSpeed(35).toFixed(0) }} · R 20:
      {{ curveSpeed(20).toFixed(0) }} mm/s
    </p>

    <div class="buttons">
      <button @click="emit('restart')">Neustart (R)</button>
      <button @click="emit('defaults')">Standardwerte</button>
      <button @click="copy">{{ copied ? 'Kopiert' : 'Werte kopieren' }}</button>
    </div>

    <SoundControls />

    <p class="keys">
      Gas: 1–{{ hud.cars.length }} oder Leertaste/Maus · B Bots · P Pause · N Schritt · Z Zeitlupe · R Neustart · H Panel
    </p>
  </aside>
</template>

<style scoped>
.panel {
  position: fixed;
  top: 10px;
  right: 10px;
  width: min(330px, calc(100vw - 20px));
  max-height: calc(100vh - 20px);
  overflow: auto;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 12px;
  backdrop-filter: blur(6px);
  user-select: text;
}
header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}
.x {
  background: none;
  border: none;
  color: var(--muted);
  font-size: 14px;
  cursor: pointer;
}
.stats {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 10px;
  margin: 0 0 8px;
}
.stats dt {
  color: var(--muted);
}
.stats dd {
  margin: 0;
}
.hot {
  color: #ff6b6b;
}
.tuning {
  display: grid;
  gap: 4px;
}
.tuning label {
  display: grid;
  grid-template-columns: 1fr 110px 44px;
  align-items: center;
  gap: 6px;
}
.tuning label.changed span {
  color: #f0e442;
}
.tuning input {
  width: 100%;
}
.tuning output {
  text-align: right;
}
.derived,
.keys {
  color: var(--muted);
  margin: 8px 0 0;
  line-height: 1.4;
}
.buttons {
  display: flex;
  gap: 6px;
  margin-top: 8px;
  flex-wrap: wrap;
}
button {
  background: rgba(143, 163, 199, 0.15);
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 4px 8px;
  font: inherit;
  cursor: pointer;
}
</style>
