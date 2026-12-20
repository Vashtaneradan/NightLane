<script setup lang="ts">
import NetApp from './NetApp.vue';
import SoloApp from './SoloApp.vue';
import SoundLabView from './ui/SoundLabView.vue';

/**
 * ?debug, ?solo or ?devices: prototype M0 on one device, without a server.
 * ?soundlab: all sounds to listen to and to tune.
 * Otherwise: the game over many devices with lobby and room code.
 */
const query = new URLSearchParams(window.location.search);
const lab = query.has('soundlab');
const solo = query.has('debug') || query.has('solo') || query.has('devices');
</script>

<template>
  <SoundLabView v-if="lab" />
  <SoloApp v-else-if="solo" />
  <NetApp v-else />
</template>
