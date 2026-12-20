<script setup lang="ts">
import { computed, ref } from 'vue';
import { DEFAULT_PARAMS, GLIDER_STATS, PARAM_INFO, STANDARD_WEIGHT, type PhysicsParams } from '@nightlane/shared';
import type { HudState } from '../game/game.ts';
import { VEHICLES } from '../game/vehicles.ts';
import { GLIDER_INFO, GLIDER_KEYS, type GliderTuning } from './params.ts';
import SoundControls from './SoundControls.vue';

const props = defineProps<{ hud: HudState; params: PhysicsParams; gliders: GliderTuning; ownVehicle: number; gap?: number | null }>();
const emit = defineEmits<{
  param: [key: keyof PhysicsParams, value: number];
  gliders: [tuning: GliderTuning];
  gap: [mm: number];
  defaults: [];
  restart: [];
  close: [];
}>();

const keys = Object.keys(PARAM_INFO) as (keyof PhysicsParams)[];
const copied = ref(false);

// Glider properties (KONZEPT.md, section 8.9). The panel shows one glider, first the glider of car 1.
const chosen = ref(props.ownVehicle);
const glider = computed(() => props.gliders.stats[chosen.value]);
type GliderKey = (typeof GLIDER_KEYS)[number];

function setGlider(key: GliderKey, value: number): void {
  const stats = props.gliders.stats.map((g, i) => (i === chosen.value ? { ...g, [key]: value } : g));
  emit('gliders', { on: props.gliders.on, stats });
}

function setGliderOn(on: boolean): void {
  emit('gliders', { on, stats: props.gliders.stats });
}

function gliderChanged(key: GliderKey): boolean {
  return glider.value?.[key] !== GLIDER_STATS[chosen.value]?.[key];
}

/** Motor force of the chosen glider with the current physics values, in mm/s². */
const gliderAccel = computed(() => (glider.value ? (props.params.motorAccel * STANDARD_WEIGHT) / glider.value.weight : 0));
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
  const gliders = props.gliders.stats.map((g, i) => ({ name: VEHICLES[i]?.name ?? '', ...g }));
  const json = JSON.stringify({ params: props.params, gliders: { on: props.gliders.on, stats: gliders } }, null, 2);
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

    <section class="tuning gliders">
      <div class="ghead">
        <label class="check"><input type="checkbox" :checked="gliders.on" @change="setGliderOn(($event.target as HTMLInputElement).checked)" /> Gleiter-Eigenschaften</label>
        <select v-model.number="chosen" :disabled="!gliders.on">
          <option v-for="(v, i) in VEHICLES" :key="v.id" :value="i">{{ i + 1 }} {{ v.name }}{{ i === ownVehicle ? ' (Auto 1)' : '' }}</option>
        </select>
      </div>
      <template v-if="gliders.on && glider">
        <label v-for="key in GLIDER_KEYS" :key="key" :class="{ changed: gliderChanged(key) }">
          <span>{{ GLIDER_INFO[key].label }}</span>
          <input
            type="range"
            :min="GLIDER_INFO[key].min"
            :max="GLIDER_INFO[key].max"
            :step="GLIDER_INFO[key].step"
            :value="glider[key]"
            @input="setGlider(key, Number(($event.target as HTMLInputElement).value))"
          />
          <output>{{ glider[key] }}</output>
        </label>
        <p class="derived">Motorkraft {{ gliderAccel.toFixed(0) }} mm/s². Werte bei Standard-Physik, die Regler oben ändern alle Gleiter gleich.</p>
      </template>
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
.gliders {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--line);
}
.ghead {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
}
.tuning label.check {
  display: flex;
  gap: 6px;
}
.tuning label.check input {
  width: auto;
}
select {
  background: rgba(143, 163, 199, 0.15);
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 6px;
  font: inherit;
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
