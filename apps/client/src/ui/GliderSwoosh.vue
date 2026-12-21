<script setup lang="ts">
import { ref, useId } from 'vue';
import { LOGO_BG, LOGO_MAGENTA, LOGO_TEAL, LOGO_ANGLE, engineSpots, nightMix, taper } from './logo/geometry.ts';
import { SWOOSH_MS, SWOOSH_TRAIL, SWOOSH_TRAIL_WIDTH, swooshPlan } from './logo/swoosh.ts';
import { VEHICLES, type Vehicle } from '../game/vehicles.ts';

/**
 * Screen change with the logo gliders (KONZEPT.md, section 8.5): the Stiletto and the
 * Shuriken swoosh diagonally over the whole screen. play() starts the flight and tells
 * when the new screen fades in. When the device asks for less motion, nothing flies.
 */
const uid = `sw${useId().replace(/[^A-Za-z0-9]/g, '')}`;
const url = (name: string): string => `url(#${uid}-${name})`;

const byId = (id: string): Vehicle => VEHICLES.find((v) => v.id === id) as Vehicle;
const ships = [
  { key: 'a', vehicle: byId('stiletto'), color: LOGO_TEAL, heading: LOGO_ANGLE },
  { key: 'b', vehicle: byId('shuriken'), color: LOGO_MAGENTA, heading: LOGO_ANGLE + 180 },
].map((s) => {
  // The trail starts at the back of the engines and runs to -x.
  const back = Math.min(...engineSpots(s.vehicle).map((e) => e.x)) + 0.5;
  return {
    ...s,
    back,
    dark: nightMix(s.color, 0.62),
    glow: taper(back - SWOOSH_TRAIL, back, SWOOSH_TRAIL_WIDTH * 2.6, 0.8),
    main: taper(back - SWOOSH_TRAIL, back, SWOOSH_TRAIL_WIDTH, 0.9),
    core: taper(back - SWOOSH_TRAIL * 0.5, back, SWOOSH_TRAIL_WIDTH * 0.34, 1.2),
  };
});

const view = ref('0 0 360 740');
const scale = ref(1);
const playing = ref(false);
const els: SVGGElement[] = [];
let anims: Animation[] = [];

/** Starts the flight. Returns when the new screen fades in, in ms, or null when nothing flies. */
function play(): { fadeAt: number; fadeMs: number } | null {
  if (typeof Element.prototype.animate !== 'function') return null;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  for (const a of anims) a.cancel();
  const w = window.innerWidth;
  const h = window.innerHeight;
  const plan = swooshPlan(w, h);
  view.value = `0 0 ${w} ${h}`;
  scale.value = plan.scale;
  playing.value = true;
  const tr = (p: { x: number; y: number }): string => `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
  anims = els.map((el, i) => {
    const path = i === 0 ? plan.a : plan.b;
    return el.animate(
      [
        { transform: tr(path.from), opacity: 1 },
        { opacity: 1, offset: 0.82 },
        { transform: tr(path.to), opacity: 0 },
      ],
      { duration: SWOOSH_MS, easing: 'linear', fill: 'both' },
    );
  });
  const last = anims[anims.length - 1];
  last?.finished.then(
    () => {
      playing.value = false;
      for (const a of anims) a.cancel();
      anims = [];
    },
    () => {},
  );
  return { fadeAt: plan.fadeAt, fadeMs: plan.fadeMs };
}

defineExpose({ play });
</script>

<template>
  <svg v-show="playing" class="swoosh" :viewBox="view" aria-hidden="true">
    <defs>
      <filter :id="`${uid}-tglow`" x="-0.2" y="-1.5" width="1.4" height="4">
        <feGaussianBlur stdDeviation="9" />
      </filter>
      <filter :id="`${uid}-glow`" x="-1" y="-1" width="3" height="3">
        <feGaussianBlur stdDeviation="8" />
      </filter>
      <template v-for="s in ships" :key="s.key">
        <linearGradient :id="`${uid}-glow-${s.key}`" gradientUnits="userSpaceOnUse" :x1="s.back - SWOOSH_TRAIL" :x2="s.back" y1="0" y2="0">
          <stop offset="0" :stop-color="s.color" stop-opacity="0" />
          <stop offset="1" :stop-color="s.color" stop-opacity="0.85" />
        </linearGradient>
        <linearGradient :id="`${uid}-main-${s.key}`" gradientUnits="userSpaceOnUse" :x1="s.back - SWOOSH_TRAIL" :x2="s.back" y1="0" y2="0">
          <stop offset="0" :stop-color="s.color" stop-opacity="0" />
          <stop offset="0.55" :stop-color="s.color" stop-opacity="0.75" />
          <stop offset="1" :stop-color="s.color" stop-opacity="1" />
        </linearGradient>
        <linearGradient :id="`${uid}-core-${s.key}`" gradientUnits="userSpaceOnUse" :x1="s.back - SWOOSH_TRAIL * 0.5" :x2="s.back" y1="0" y2="0">
          <stop offset="0" stop-color="#fff" stop-opacity="0" />
          <stop offset="1" stop-color="#fff" stop-opacity="0.9" />
        </linearGradient>
      </template>
    </defs>
    <g v-for="(s, i) in ships" :key="s.key" :ref="(el) => (els[i] = el as SVGGElement)">
      <g :transform="`rotate(${s.heading}) scale(${scale})`">
        <path :d="s.glow" :fill="url(`glow-${s.key}`)" :filter="url('tglow')" />
        <path :d="s.main" :fill="url(`main-${s.key}`)" />
        <path :d="s.core" :fill="url(`core-${s.key}`)" />
        <!-- The glider paths have y up, like in the race. -->
        <g :filter="url('glow')" opacity="0.55" transform="scale(1 -1)">
          <path :d="s.vehicle.body" :fill="s.color" />
          <path :d="s.vehicle.engines" :fill="s.color" />
        </g>
        <g transform="scale(1 -1)">
          <path v-if="s.vehicle.wing" :d="s.vehicle.wing" :fill="s.dark" />
          <path :d="s.vehicle.body" :fill="s.color" />
          <path v-if="s.vehicle.panel" :d="s.vehicle.panel" :fill="s.dark" fill-opacity="0.7" />
          <path :d="s.vehicle.cockpit" :fill="LOGO_BG" fill-opacity="0.62" />
          <path :d="s.vehicle.engines" fill="#fff" />
          <circle v-for="(l, k) in s.vehicle.lights" :key="k" :cx="l.x" :cy="l.y" r="1.6" fill="#fff3d6" />
        </g>
      </g>
    </g>
  </svg>
</template>

<style scoped>
.swoosh {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 50;
  pointer-events: none;
  overflow: visible;
}
</style>
