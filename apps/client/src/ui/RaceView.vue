<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import type { RaceSetup } from '@nightlane/shared';
import { NetGame, type NetHudState } from '../game/netGame.ts';
import type { Session } from '../net/session.ts';
import NetHud from './NetHud.vue';

const props = defineProps<{ session: Session; race: RaceSetup; you: string; stats: boolean }>();

const host = ref<HTMLDivElement | null>(null);
const hud = shallowRef<NetHudState | null>(null);
let game: NetGame | null = null;

onMounted(async () => {
  if (!host.value) return;
  game = new NetGame(props.session, props.race, props.you);
  game.onHud = (state) => {
    hud.value = state;
  };
  await game.mount(host.value);
  // For tests in the browser console.
  (window as { nightlane?: NetGame }).nightlane = game;
});

onBeforeUnmount(() => game?.destroy());
</script>

<template>
  <div ref="host" class="stage" />
  <NetHud v-if="hud" :hud="hud" :stats="stats" />
</template>

<style scoped>
.stage {
  position: fixed;
  inset: 0;
  touch-action: none;
}
</style>
