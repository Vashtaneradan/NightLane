<script setup lang="ts">
/**
 * Round tacho of the own glider (KONZEPT.md, section 8.4): speed on the outer
 * arc, slip meter on the inner arc, shield as shields in the gap at the bottom.
 */
import { computed } from 'vue';
import { TACHO_MAX_KMH } from '../game/hud.ts';

const props = defineProps<{
  kmh: number;
  /** Top speed of the glider without damage, in km/h. */
  top: number;
  /** Top speed now, in km/h. Lower than top while the glider is damaged. */
  limit: number;
  /** Slip meter, 0 to 1. */
  slip: number;
  color: string;
  shield: number;
  /** 0: no shield (the glider properties are off). */
  shieldMax: number;
  damaged: boolean;
}>();

const C = 68;
const OUTER = 58;
const INNER = 46;
/** The scale starts at the bottom left and turns 270° clockwise. */
const START_DEG = 135;
const SWEEP_DEG = 270;
const OUTER_LENGTH = (OUTER * SWEEP_DEG * Math.PI) / 180;
const INNER_LENGTH = (INNER * SWEEP_DEG * Math.PI) / 180;

function point(frac: number, r: number): { x: number; y: number } {
  const a = ((START_DEG + SWEEP_DEG * frac) * Math.PI) / 180;
  return { x: C + r * Math.cos(a), y: C + r * Math.sin(a) };
}

function arc(r: number): string {
  const a = point(0, r);
  const b = point(1, r);
  return `M${a.x.toFixed(2)} ${a.y.toFixed(2)} A${r} ${r} 0 1 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
}

const OUTER_ARC = arc(OUTER);
const INNER_ARC = arc(INNER);
/** A mark each 100 km/h. */
const TICKS = Array.from({ length: Math.floor(TACHO_MAX_KMH / 100) + 1 }, (_, k) => {
  const f = (k * 100) / TACHO_MAX_KMH;
  return { a: point(f, 64), b: point(f, 68) };
});

const frac = (v: number): number => Math.max(0, Math.min(1, v / TACHO_MAX_KMH));
const speed = computed(() => frac(props.kmh));
const speedDash = computed(() => `${(speed.value * OUTER_LENGTH).toFixed(2)} ${OUTER_LENGTH.toFixed(2)}`);
/** Amber zone between the top speed now and the top speed without damage. */
const lockDash = computed(() => {
  const a = frac(props.limit) * OUTER_LENGTH;
  const b = frac(props.top) * OUTER_LENGTH;
  return `0 ${a.toFixed(2)} ${Math.max(0, b - a).toFixed(2)} ${OUTER_LENGTH.toFixed(2)}`;
});
const topMark = computed(() => ({ a: point(frac(props.top), 51), b: point(frac(props.top), 66) }));
const slip = computed(() => Math.max(0, Math.min(1, props.slip)));
const slipDash = computed(() => `${(slip.value * INNER_LENGTH).toFixed(2)} ${INNER_LENGTH.toFixed(2)}`);
/** The own color turns red while the glider slips. */
const slipColor = computed(() => `color-mix(in oklab, #ff2a2a ${Math.round(slip.value * 100)}%, ${props.color})`);
</script>

<template>
  <div class="tacho" :style="{ '--c': color, '--slip': slipColor }">
    <!-- Only the tacho gets a dark backing, so it stays easy to read on the bright city. -->
    <div class="backing" aria-hidden="true" />
    <svg viewBox="0 0 136 136" aria-hidden="true">
      <line v-for="(t, k) in TICKS" :key="k" class="tick" :x1="t.a.x" :y1="t.a.y" :x2="t.b.x" :y2="t.b.y" />
      <path class="track" :d="OUTER_ARC" />
      <path v-if="damaged && limit < top" class="lock" :d="OUTER_ARC" :stroke-dasharray="lockDash" />
      <template v-if="speed > 0.004">
        <path class="speed-glow" :d="OUTER_ARC" :stroke-dasharray="speedDash" />
        <path class="speed" :d="OUTER_ARC" :stroke-dasharray="speedDash" />
      </template>
      <line class="top" :x1="topMark.a.x" :y1="topMark.a.y" :x2="topMark.b.x" :y2="topMark.b.y" />
      <path class="slip-track" :d="INNER_ARC" />
      <path v-if="slip > 0.01" class="slip" :d="INNER_ARC" :stroke-dasharray="slipDash" />
    </svg>
    <div class="value">
      <div class="kmh">{{ Math.round(kmh) }}</div>
      <div class="unit">KM/H</div>
    </div>
    <div v-if="shieldMax > 0" class="shields" :class="{ damaged }" role="img" :aria-label="`Schild ${damaged ? 0 : shield} von ${shieldMax}`">
      <svg v-for="n in shieldMax" :key="n" viewBox="0 0 12 14" :class="{ full: !damaged && n <= shield }">
        <path d="M6 1L11 3V7C11 10 8.8 12.2 6 13C3.2 12.2 1 10 1 7V3Z" />
      </svg>
    </div>
  </div>
</template>

<style scoped>
.tacho {
  position: relative;
  flex: none;
  width: 136px;
  height: 136px;
}
.backing {
  position: absolute;
  inset: 2px;
  border-radius: 50%;
  background: radial-gradient(closest-side, rgba(5, 8, 15, 0.86), rgba(5, 8, 15, 0.7) 78%, rgba(5, 8, 15, 0));
}
svg {
  position: absolute;
  inset: 0;
  width: 136px;
  height: 136px;
  overflow: visible;
  fill: none;
}
.tick {
  stroke: rgba(169, 181, 207, 0.7);
  stroke-width: 1.5;
  stroke-linecap: round;
}
.track {
  stroke: rgba(143, 163, 199, 0.22);
  stroke-width: 8;
  stroke-linecap: round;
}
.lock {
  stroke: #ffaa3c;
  stroke-width: 8;
  opacity: 0.55;
}
.speed {
  stroke: var(--c);
  stroke-width: 8;
  stroke-linecap: round;
}
.speed-glow {
  stroke: var(--c);
  stroke-width: 15;
  stroke-linecap: round;
  opacity: 0.22;
}
.top {
  stroke: #fff;
  stroke-width: 2;
  stroke-linecap: round;
}
.slip-track {
  stroke: rgba(143, 163, 199, 0.18);
  stroke-width: 4;
  stroke-linecap: round;
}
.slip {
  stroke: var(--slip);
  stroke-width: 4;
  stroke-linecap: round;
}
.value {
  position: absolute;
  left: 0;
  right: 0;
  top: 43px;
  line-height: 1;
  text-align: center;
}
.kmh {
  font-size: 34px;
  font-weight: 800;
}
.unit {
  margin-top: 3px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.1em;
  color: #a9b5cf;
}
.shields {
  position: absolute;
  left: 0;
  right: 0;
  top: 103px;
  display: flex;
  justify-content: center;
  gap: 2px;
}
.shields svg {
  position: static;
  width: 11px;
  height: 13px;
  stroke: rgba(143, 163, 199, 0.45);
  stroke-width: 1.2;
}
.shields svg.full {
  fill: var(--c);
  stroke: var(--c);
  filter: drop-shadow(0 0 3px var(--c));
}
.shields.damaged svg {
  stroke: #ffaa3c;
  animation: blink 1.6s ease-in-out infinite;
}
@keyframes blink {
  50% {
    opacity: 0.4;
  }
}
</style>
