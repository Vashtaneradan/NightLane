<script setup lang="ts">
import NetApp from './NetApp.vue';
import SoloApp from './SoloApp.vue';

/**
 * ?debug, ?solo or ?devices: prototype M0 on one device, without a server.
 * Otherwise: the game over many devices with lobby and room code.
 */
const query = new URLSearchParams(window.location.search);
const solo = query.has('debug') || query.has('solo') || query.has('devices');
</script>

<template>
  <SoloApp v-if="solo" />
  <NetApp v-else />
</template>
