<script setup lang="ts">
/**
 * Shield of the own glider (KONZEPT.md, section 8.9): one small mark for each
 * point. A damaged glider shows how many laps without a crash it still needs.
 */
defineProps<{ shield: number; max: number; damaged: boolean; cleanLaps: number; repairLaps: number; color: string }>();
</script>

<template>
  <div v-if="max > 0" class="shield" :class="{ damaged }" :style="{ '--c': color }">
    <i v-for="n in max" :key="n" :class="{ full: !damaged && n <= shield }" />
    <span v-if="damaged">Angeschlagen · Reparatur {{ cleanLaps }}/{{ repairLaps }}</span>
  </div>
</template>

<style scoped>
.shield {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 8px;
  opacity: 0.8;
}
.shield i {
  width: 11px;
  height: 5px;
  border-radius: 2px;
  border: 1px solid color-mix(in oklab, var(--c) 45%, transparent);
  transition:
    background 0.25s,
    border-color 0.25s;
}
.shield i.full {
  background: var(--c);
  border-color: var(--c);
  box-shadow: 0 0 5px color-mix(in oklab, var(--c) 60%, transparent);
}
.shield.damaged i {
  border-color: rgba(255, 170, 60, 0.55);
}
.shield span {
  margin-left: 5px;
  font-size: 11px;
  line-height: 1;
  color: #ffaa3c;
  text-shadow: 0 1px 4px #000;
  animation: blink 1.6s ease-in-out infinite;
}
@keyframes blink {
  50% {
    opacity: 0.45;
  }
}
</style>
