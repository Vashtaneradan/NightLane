<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { PlayerInfo } from '@nightlane/shared';
import { playerColor } from '../game/colors.ts';
import type { Session } from '../net/session.ts';

/**
 * Pause of the race while a device is gone (KONZEPT.md, section 3.7): for
 * whom the race waits, and how long at most. All gliders stand, so the text
 * can be in the middle of the screen.
 */
const props = defineProps<{ session: Session }>();
const st = props.session.state;

/** Time until the button shows, in ms. Most pauses are shorter, and a finger that gives gas must not hit it. */
const BUTTON_DELAY_MS = 3000;

const openedAt = performance.now();
const now = ref(openedAt);
const timer = setInterval(() => (now.value = performance.now()), 200);
onBeforeUnmount(() => clearInterval(timer));

/** Without an own connection, the status line at the bottom says it all. */
const waiting = computed<PlayerInfo[]>(() => {
  if (st.status !== 'open' || !st.pause) return [];
  const missing = st.pause.missing;
  return (st.lobby?.players ?? []).filter((p) => missing.includes(p.id) && p.id !== st.you);
});
const seconds = computed(() => {
  void now.value;
  return st.pause ? Math.max(0, Math.ceil((st.pause.until - props.session.serverNow()) / 1000)) : 0;
});
/** The host decides. When the host is gone, each player can do it. */
const canGoOn = computed(() => {
  const host = st.lobby?.players.find((p) => p.host);
  return waiting.value.length > 0 && now.value - openedAt >= BUTTON_DELAY_MS && (!host || host.id === st.you || st.pause?.missing.includes(host.id) === true);
});
</script>

<template>
  <div class="pause">
    <div class="big">Pause</div>
    <div v-if="waiting.length > 0" class="small">
      Warte auf
      <template v-for="(p, i) in waiting" :key="p.id"
        >{{ i === 0 ? '' : i === waiting.length - 1 ? ' und ' : ', ' }}<b :style="{ color: playerColor(p.color) }">{{ p.name }}</b></template
      >
      <span class="time"> · {{ seconds }} s</span>
    </div>
    <button v-if="canGoOn" @click="session.send({ t: 'goOn' })">Ohne {{ waiting.length === 1 ? waiting[0]?.name : 'sie' }} weiter</button>
  </div>
</template>

<style scoped>
.pause {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 0 20px;
  text-align: center;
  pointer-events: none;
  background: rgba(5, 8, 15, 0.62);
  animation: pause-in 0.25s ease-out;
}
.big {
  font-size: clamp(40px, 14vw, 88px);
  font-weight: 800;
  line-height: 1.1;
}
.small {
  margin-top: 8px;
  font-size: 17px;
  color: #cbd5e1;
}
.time {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
button {
  margin-top: 22px;
  min-height: 48px;
  max-width: 100%;
  padding: 10px 20px;
  font: inherit;
  font-size: 16px;
  color: var(--text);
  background: #1b4a6b;
  border: 1px solid #56b4e9;
  border-radius: 10px;
  pointer-events: auto;
}
@keyframes pause-in {
  from {
    opacity: 0;
  }
}
</style>
