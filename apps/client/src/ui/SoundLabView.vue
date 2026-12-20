<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { sound } from '../audio/engine.ts';
import { mountSoundLab } from '../audio/lab/lab.ts';

/** ?soundlab: all sounds to listen to and to tune, with the same code as the game. */
const host = ref<HTMLDivElement | null>(null);
let unmount: (() => void) | null = null;

onMounted(() => {
  if (host.value) unmount = mountSoundLab(host.value, sound);
});
onBeforeUnmount(() => unmount?.());
</script>

<template>
  <div ref="host" class="host" />
</template>

<style scoped>
.host {
  position: fixed;
  inset: 0;
}
</style>
