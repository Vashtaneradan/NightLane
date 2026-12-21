<script setup lang="ts">
import { computed } from 'vue';
import { formatTime } from '../game/game.ts';
import type { NetHudState } from '../game/netGame.ts';
import ShieldPips from './ShieldPips.vue';

const props = defineProps<{ hud: NetHudState; stats: boolean }>();

const count = computed(() => Math.ceil(props.hud.countdown));

function slipColor(color: string, slip: number): string {
  const p = Math.round(Math.min(1, slip) * 100);
  return `color-mix(in oklab, #ff2a2a ${p}%, ${color})`;
}
</script>

<template>
  <!-- The own color all the time: a thin glowing frame at the screen edge. Brighter in the countdown. -->
  <div v-if="hud.car >= 0" class="frame" :class="{ strong: hud.countdown > 0 }" :style="{ '--c': hud.color }" />
  <div class="hud">
    <div v-if="hud.car >= 0" class="me">
      <div class="who" :style="{ '--c': hud.color }">
        <i />
        <span>{{ hud.name || 'Du' }}</span>
      </div>
      <!-- In the finish the note stays small in the corner, so it does not hide the track of the others. -->
      <div v-if="hud.finished" class="lap done" :style="{ color: hud.color }">Im Ziel</div>
      <div v-else class="lap">Runde {{ Math.min(hud.laps + 1, hud.totalLaps) }}/{{ hud.totalLaps }}</div>
      <div class="time">{{ formatTime(hud.lapTime) }}</div>
      <div v-if="hud.bestLap > 0" class="small">Beste {{ formatTime(hud.bestLap) }}</div>
      <!-- Shield and slip meter under the time, where they are easy to see (KONZEPT.md, section 8.4). -->
      <div class="gauges">
        <ShieldPips
          v-if="!hud.finished"
          class="pips"
          :shield="hud.shield"
          :max="hud.shieldMax"
          :damaged="hud.damaged"
          :clean-laps="hud.cleanLaps"
          :repair-laps="hud.repairLaps"
          :color="hud.color"
        />
        <div class="slip">
          <i :style="{ width: `${hud.slip * 100}%`, background: slipColor(hud.color, hud.slip), boxShadow: `0 0 10px ${slipColor(hud.color, hud.slip)}` }" />
        </div>
      </div>
    </div>

    <div v-if="hud.countdown > 0" class="countdown" :style="{ color: hud.color }">
      {{ count }}
      <div v-if="hud.car >= 0" class="youare">Du bist {{ hud.colorName }}</div>
    </div>
    <div v-else-if="hud.flash" class="flash" :class="{ best: hud.flash.best }">{{ hud.flash.text }}</div>


    <dl v-if="stats" class="stats">
      <dt>FPS</dt>
      <dd>{{ hud.stats.fps }}</dd>
      <dt>Tick</dt>
      <dd>{{ hud.stats.tick }}</dd>
      <dt>Uhr</dt>
      <dd>{{ hud.stats.offset.toFixed(1) }} ms</dd>
      <dt>Ping</dt>
      <dd>{{ Number.isFinite(hud.stats.rtt) ? hud.stats.rtt.toFixed(0) : '–' }} ms</dd>
      <dt>Rollback/s</dt>
      <dd>{{ hud.stats.rollbacksPerSec.toFixed(1) }}</dd>
      <dt>Hash</dt>
      <dd>{{ hud.stats.hashOk }} ok · {{ hud.stats.hashBad }} ✕</dd>
      <dt>Snapshots</dt>
      <dd>{{ hud.stats.resyncs }}</dd>
    </dl>
  </div>
</template>

<style scoped>
.frame {
  position: fixed;
  inset: 0;
  pointer-events: none;
  box-shadow:
    inset 0 0 0 3px color-mix(in oklab, var(--c) 55%, transparent),
    inset 0 0 22px color-mix(in oklab, var(--c) 30%, transparent);
  transition: box-shadow 0.6s ease-out;
}
.frame.strong {
  box-shadow:
    inset 0 0 0 6px var(--c),
    inset 0 0 70px color-mix(in oklab, var(--c) 55%, transparent);
  animation: pulse 1s ease-in-out infinite;
}
@keyframes pulse {
  50% {
    opacity: 0.55;
  }
}
.who {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 4px;
  font-size: 15px;
  font-weight: 700;
  color: var(--c);
}
.who i {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--c);
  box-shadow: 0 0 10px var(--c);
}
.youare {
  margin-top: 4px;
  font-size: 22px;
  text-align: center;
  white-space: nowrap;
}
.hud {
  position: fixed;
  inset: 0;
  pointer-events: none;
  padding: max(12px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom))
    max(14px, env(safe-area-inset-left));
}
.me {
  line-height: 1.15;
  text-shadow: 0 1px 6px #000;
}
.lap {
  font-size: 13px;
  color: var(--muted);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.lap.done {
  font-weight: 800;
}
.time {
  font-size: 24px;
  font-weight: 700;
}
.small {
  display: flex;
  gap: 12px;
  font-size: 13px;
  color: var(--muted);
}
.countdown,
.flash {
  position: absolute;
  top: 30%;
  left: 50%;
  transform: translateX(-50%);
  font-weight: 800;
  text-shadow: 0 0 24px currentColor;
}
.countdown {
  font-size: 120px;
}
.flash {
  font-size: 30px;
  text-shadow: 0 0 18px rgba(255, 255, 255, 0.35);
}
.flash.best {
  color: var(--good);
}
.stats {
  position: absolute;
  right: max(10px, env(safe-area-inset-right));
  top: max(10px, env(safe-area-inset-top));
  display: grid;
  grid-template-columns: auto auto;
  gap: 2px 10px;
  margin: 0;
  padding: 6px 10px;
  font-size: 11px;
  background: rgba(5, 8, 15, 0.7);
  border-radius: 8px;
}
.stats dt {
  color: var(--muted);
}
.stats dd {
  margin: 0;
  text-align: right;
}
/* Shield and slip meter under the lap time. */
.gauges {
  display: grid;
  gap: 6px;
  width: 170px;
  margin-top: 8px;
}
.gauges .pips :deep(i) {
  width: 15px;
  height: 7px;
}
.gauges .pips {
  height: 10px;
  opacity: 1;
}
.slip {
  height: 9px;
  border-radius: 5px;
  background: rgba(143, 163, 199, 0.22);
  border: 1px solid rgba(143, 163, 199, 0.35);
  overflow: hidden;
}
.slip i {
  display: block;
  height: 100%;
  border-radius: 4px;
}
</style>
