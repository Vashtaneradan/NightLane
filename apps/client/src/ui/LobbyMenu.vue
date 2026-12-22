<script setup lang="ts">
import FullscreenButton from './FullscreenButton.vue';
import SoundButton from './SoundButton.vue';

/**
 * Menu behind the three dots of the lobby (KONZEPT.md, section 8.5): what is
 * not needed before each race. A tap outside closes it. Full screen and sound
 * switch in place, so the menu stays open for them.
 */
defineProps<{
  /** Show "Geräte neu verbinden": the devices have links. Without links, the lobby has a large button. */
  reconnect: boolean;
}>();
const emit = defineEmits<{ close: []; connect: []; guide: []; level: []; leave: [] }>();
</script>

<template>
  <div class="back" @click="emit('close')" />
  <div class="menu">
    <button v-if="reconnect" class="row" @click="emit('connect')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4H4v16h3M17 4h3v16h-3M8 12h8M10 9.5L7.5 12l2.5 2.5M14 9.5l2.5 2.5-2.5 2.5" /></svg>
      <span class="text">Geräte neu verbinden</span>
    </button>
    <button class="row" @click="emit('guide')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.7 2.2c-.8 .45-1.2 .95-1.2 1.8M12 16.8v.01" /></svg>
      <span class="text">Anleitung</span>
    </button>
    <hr />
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
  max-height: calc(100dvh - 66px);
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
    min-height: 38px;
    padding-block: 1px;
  }
}
hr {
  height: 1px;
  margin: 3px 0;
  border: none;
  background: var(--line);
}
</style>
