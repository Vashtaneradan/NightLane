<script setup lang="ts">
import FullscreenButton from './FullscreenButton.vue';
import SoundButton from './SoundButton.vue';

/**
 * Menu behind the three dots of the lobby (KONZEPT.md, section 8.5): what is
 * not needed before each race. A tap outside closes it. Full screen and sound
 * switch in place, so the menu stays open for them.
 */
defineProps<{
  /** Show "Strecke einstellen". */
  host: boolean;
  /** Show "Geräte neu verbinden": the devices have links. Without links, the lobby has a large button. */
  reconnect: boolean;
}>();
const emit = defineEmits<{ close: []; connect: []; settings: []; level: []; leave: [] }>();
</script>

<template>
  <div class="back" @click="emit('close')" />
  <div class="menu">
    <button v-if="reconnect" class="row" @click="emit('connect')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4H4v16h3M17 4h3v16h-3M8 12h8M10 9.5L7.5 12l2.5 2.5M14 9.5l2.5 2.5-2.5 2.5" /></svg>
      <span class="text">Geräte neu verbinden</span>
    </button>
    <button v-if="host" class="row" @click="emit('settings')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>
      <span class="text">Strecke einstellen<small>Kreuzung, Brücke, Steilkurve</small></span>
    </button>
    <hr v-if="reconnect || host" />
    <FullscreenButton row />
    <SoundButton row />
    <button class="row" @click="emit('level')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 20V9M12 20V5M18 20V12" /></svg>
      <span class="text">Lautstärke angleichen</span>
    </button>
    <hr />
    <button class="row leave" @click="emit('leave')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" /></svg>
      <span class="text">Raum verlassen</span>
    </button>
  </div>
</template>

<style scoped>
.back {
  position: fixed;
  inset: 0;
  z-index: 20;
}
/* Below the three dots: the parent of this menu is their box. */
.menu {
  position: absolute;
  top: calc(100% + 2px);
  right: 0;
  z-index: 21;
  width: 262px;
  max-height: calc(100dvh - 84px);
  overflow-y: auto;
  padding: 4px 0;
  border: 1px solid rgba(143, 163, 199, 0.4);
  border-radius: 14px;
  background: #121a2e;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
}
.menu :deep(.row) {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 46px;
  padding: 4px 14px;
  border: none;
  background: none;
  color: var(--text);
  font: inherit;
  font-size: 15px;
  line-height: 1.25;
  text-align: left;
  cursor: pointer;
}
.menu :deep(.row svg) {
  flex: none;
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.menu :deep(.row .text) {
  flex: 1;
  min-width: 0;
}
.menu :deep(.row .state) {
  color: var(--muted);
}
.menu .row.leave {
  color: #ff9b90;
}
/* Phone across: all rows fit without scrolling. */
@media (max-height: 420px) {
  .menu :deep(.row) {
    min-height: 40px;
    padding-block: 2px;
  }
}
small {
  display: block;
  font-size: 12px;
  color: var(--muted);
}
hr {
  height: 1px;
  margin: 3px 0;
  border: none;
  background: var(--line);
}
</style>
