<script setup lang="ts">
import { onBeforeUnmount, shallowRef } from 'vue';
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
