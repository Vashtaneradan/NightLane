<script setup lang="ts">
import { computed } from 'vue';
import { formatTime, type HudState } from '../game/game.ts';
import ShieldPips from './ShieldPips.vue';

const props = defineProps<{ hud: HudState; debug: boolean }>();

const me = computed(() => props.hud.cars[0]);
const others = computed(() => (props.debug ? props.hud.cars : []));

/** The slip meter gets red when it fills (KONZEPT.md, section 8.4). */
function slipColor(color: string, slip: number): string {
  const p = Math.round(Math.min(1, slip) * 100);
  return `color-mix(in oklab, #ff2a2a ${p}%, ${color})`;
}
</script>

<template>
  <div class="hud">
    <div class="brand">NightLane <span>race across screens</span></div>

    <div v-if="me && !debug" class="me">
      <div class="lap">Runde {{ me.laps + 1 }}</div>
      <div class="time">{{ formatTime(me.lapTime) }}</div>
      <div class="small">
        <span v-if="me.bestLap > 0">Beste {{ formatTime(me.bestLap) }}</span>
        <span>Abflüge {{ me.crashes }}</span>
      </div>
    </div>

    <div v-if="debug" class="list">
      <div v-for="(car, i) in others" :key="i" class="row">
        <span class="chip" :style="{ background: car.color }">{{ i + 1 }}</span>
        <span class="mono">R{{ car.laps + 1 }}</span>
        <span class="mono">{{ formatTime(car.lapTime) }}</span>
        <span class="mono muted">{{ car.bestLap > 0 ? formatTime(car.bestLap) : '–' }}</span>
        <span class="mono muted">✕{{ car.crashes }}</span>
        <span class="mono muted" title="Haftgrenze mit Fahrhilfe">{{ car.grip.toFixed(0) }}</span>
        <span v-if="car.shieldMax > 0" class="mono" :class="car.damaged ? 'hurt' : 'muted'" title="Schild (Body)">{{
          car.damaged ? `angeschl. ${car.cleanLaps}/${hud.repairLaps}` : `◆${car.shield}/${car.shieldMax}`
        }}</span>
        <span class="bar"><i :style="{ width: `${car.slip * 100}%`, background: slipColor(car.color, car.slip) }" /></span>
        <span v-if="car.bot" class="muted">Bot</span>
        <span v-if="car.flash" class="flash-inline" :class="{ best: car.flash.best }">{{ car.flash.text }}</span>
      </div>
    </div>

    <div v-if="me?.flash && !debug" class="flash" :class="{ best: me.flash.best }">{{ me.flash.text }}</div>

    <ShieldPips
      v-if="me && !debug"
      class="pips"
      :shield="me.shield"
      :max="me.shieldMax"
      :damaged="me.damaged"
      :clean-laps="me.cleanLaps"
      :repair-laps="hud.repairLaps"
      :color="me.color"
    />
    <div v-if="me && !debug" class="slip">
      <i :style="{ width: `${me.slip * 100}%`, background: slipColor(me.color, me.slip), boxShadow: `0 0 12px ${slipColor(me.color, me.slip)}` }" />
    </div>

    <div v-if="!hud.started" class="hint">
      <p class="big">Drücken = Gas · Loslassen = bremsen</p>
      <p>Geh vor der Kurve vom Gas, sonst fliegst du raus.</p>
      <p v-if="debug" class="muted">Tasten {{ hud.cars.length > 1 ? `1–${hud.cars.length}` : '1' }} oder Leertaste · B = Bots</p>
      <p v-else class="muted">Am Computer: Leertaste</p>
    </div>

    <div v-if="hud.paused" class="paused">Pause · N = ein Schritt · P = weiter</div>
  </div>
</template>

<style scoped>
.hud {
  position: fixed;
  inset: 0;
  pointer-events: none;
  padding: max(12px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom))
    max(14px, env(safe-area-inset-left));
}
.brand {
  position: absolute;
  top: max(12px, env(safe-area-inset-top));
  right: max(14px, env(safe-area-inset-right));
  font-weight: 700;
  letter-spacing: 0.04em;
  opacity: 0.55;
  font-size: 14px;
}
.brand span {
  font-weight: 400;
  font-size: 11px;
  letter-spacing: 0.12em;
  text-transform: lowercase;
  color: var(--muted);
  margin-left: 6px;
}
@media (max-width: 520px) {
  .brand span {
    display: none;
  }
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
.time {
  font-size: 26px;
  font-weight: 700;
}
.small {
  display: flex;
  gap: 12px;
  font-size: 13px;
  color: var(--muted);
}
.list {
  display: grid;
  gap: 4px;
  font-size: 12px;
  width: max-content;
  background: rgba(5, 8, 15, 0.6);
  padding: 6px 8px;
  border-radius: 8px;
}
.row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.chip {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  color: #05080f;
  font-weight: 700;
}
.mono {
  min-width: 52px;
}
.muted {
  color: var(--muted);
}
.bar {
  width: 70px;
  height: 5px;
  border-radius: 3px;
  background: rgba(143, 163, 199, 0.18);
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
}
.flash {
  position: absolute;
  top: 18%;
  left: 50%;
  transform: translateX(-50%);
  font-size: 30px;
  font-weight: 700;
  text-shadow: 0 0 18px rgba(255, 255, 255, 0.35);
}
.flash.best,
.flash-inline.best {
  color: var(--good);
}
.slip {
  position: absolute;
  left: max(14px, env(safe-area-inset-left));
  right: max(14px, env(safe-area-inset-right));
  bottom: max(10px, env(safe-area-inset-bottom));
  height: 6px;
  border-radius: 3px;
  background: rgba(143, 163, 199, 0.15);
  overflow: hidden;
}
.slip i {
  display: block;
  height: 100%;
  border-radius: 3px;
}
.pips {
  position: absolute;
  left: max(14px, env(safe-area-inset-left));
  bottom: calc(max(10px, env(safe-area-inset-bottom)) + 12px);
}
.hurt {
  color: #ffaa3c;
}
.hint {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  text-align: center;
  gap: 4px;
  text-shadow: 0 1px 10px #000;
}
.hint p {
  margin: 0;
}
.hint .big {
  font-size: 22px;
  font-weight: 700;
}
.paused {
  position: absolute;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  background: var(--panel);
  padding: 6px 12px;
  border-radius: 8px;
  font-size: 13px;
}
</style>
