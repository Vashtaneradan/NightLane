<script setup lang="ts">
/** Round button with an X. It closes each menu of the game (KONZEPT.md, section 8.5). */
withDefaults(defineProps<{ label?: string }>(), { label: 'Schließen' });
</script>

<template>
  <button class="close" :aria-label="label" :title="label">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg>
  </button>
</template>

<style scoped>
.close {
  position: relative;
  flex: none;
  width: 40px;
  height: 40px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: #16203a;
  color: var(--text);
  cursor: pointer;
}
/* The area for the finger is larger than the button. */
.close::before {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 50%;
}
.close:active {
  background: #22304f;
}
svg {
  width: 22px;
  height: 22px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}
</style>
