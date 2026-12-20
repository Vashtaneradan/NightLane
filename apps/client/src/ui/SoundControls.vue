<script setup lang="ts">
import { onBeforeUnmount, shallowRef } from 'vue';
import { COLLISION_STYLES, CRASH_STYLES, STYLE_LABELS, type CollisionStyle, type CrashStyle } from '../audio/effects.ts';
import { sound } from '../audio/engine.ts';
import type { SoundSettings } from '../audio/settings.ts';

/** Sound on or off and the volumes, for the debug panel (KONZEPT.md, section 8.6). */
const settings = shallowRef<SoundSettings>({ ...sound.settings });
const unlocked = shallowRef(sound.unlocked);
const stop = sound.subscribe(() => {
  settings.value = { ...sound.settings };
  unlocked.value = sound.unlocked;
});
onBeforeUnmount(stop);

const sliders: { key: 'master' | 'drive' | 'effects' | 'ui'; label: string }[] = [
  { key: 'master', label: 'Lautstärke' },
  { key: 'drive', label: 'Antrieb' },
  { key: 'effects', label: 'Effekte' },
  { key: 'ui', label: 'Menü-Klicks' },
];

function onEnabled(e: Event): void {
  sound.update({ enabled: (e.target as HTMLInputElement).checked });
}

function onCrashStyle(e: Event): void {
  sound.update({ crashStyle: (e.target as HTMLSelectElement).value as CrashStyle });
  sound.play('crash', { level: 0.9 });
}

function onCollisionStyle(e: Event): void {
  sound.update({ collisionStyle: (e.target as HTMLSelectElement).value as CollisionStyle });
  sound.play('collision', { level: 0.9 });
}

function onVolume(key: (typeof sliders)[number]['key'], e: Event): void {
  sound.update({ [key]: Number((e.target as HTMLInputElement).value) });
}
</script>

<template>
  <section class="sound">
    <label class="on">
      <input type="checkbox" :checked="settings.enabled" @change="onEnabled" />
      <strong>Ton</strong>
      <span v-if="!unlocked" class="muted">startet nach dem ersten Tippen</span>
    </label>
    <label v-for="s in sliders" :key="s.key" class="volume">
      <span>{{ s.label }}</span>
      <input type="range" min="0" max="1" step="0.05" :value="settings[s.key]" :disabled="!settings.enabled" @input="onVolume(s.key, $event)" />
      <output>{{ Math.round(settings[s.key] * 100) }} %</output>
    </label>
    <label class="volume">
      <span>Abflug</span>
      <select :value="settings.crashStyle" :disabled="!settings.enabled" @change="onCrashStyle">
        <option v-for="st in CRASH_STYLES" :key="st" :value="st">{{ STYLE_LABELS[st].label }}</option>
      </select>
    </label>
    <label class="volume">
      <span>Zusammenstoß</span>
      <select :value="settings.collisionStyle" :disabled="!settings.enabled" @change="onCollisionStyle">
        <option v-for="st in COLLISION_STYLES" :key="st" :value="st">{{ STYLE_LABELS[st].label }}</option>
      </select>
    </label>
    <a class="muted" href="?soundlab" target="_blank" rel="noopener">Klanglabor: alle Töne zum Durchhören</a>
  </section>
</template>

<style scoped>
.sound {
  display: grid;
  gap: 4px;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--line);
}
.on {
  display: flex;
  align-items: center;
  gap: 6px;
}
.volume {
  display: grid;
  grid-template-columns: 1fr 110px 44px;
  align-items: center;
  gap: 6px;
}
.volume input {
  width: 100%;
}
.volume select {
  grid-column: 2 / 4;
  width: 100%;
}
.volume output {
  text-align: right;
}
.muted {
  color: var(--muted);
}
a.muted {
  margin-top: 2px;
}
</style>
