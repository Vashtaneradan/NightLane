<script lang="ts">
/** The intro plays once per app start. Back on the start screen later, the gliders are there at once. */
let introPlayed = false;
</script>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useId } from 'vue';
import {
  FLOW_PERIOD,
  LANE_DIR,
  LANE_NORMAL,
  LOGO_AHEAD,
  LOGO_BG,
  LOGO_PAIRS,
  LOGO_TOP,
  LOGO_VIEWBOX,
  LOGO_WIDTH,
  TRAIL_LENGTH,
  TWIN_TRAIL_WIDTH,
  bezierTime,
  randomSequence,
  ship,
  trailShapes,
} from './logo/geometry.ts';
import { LOGO_SUBTITLE, LOGO_TITLE } from './logo/text.ts';

/**
 * The logo (KONZEPT.md, section 8.5). With "animated" the gliders fly in and pass
 * each other, then the title shows. In idle the gliders float, the flames at the
 * engines flicker, and every 10 s the pair flies out and the next pair flies in.
 * Without "animated", or when the device asks for less motion, the logo is still.
 */
const props = withDefaults(defineProps<{ animated?: boolean }>(), { animated: false });

const uid = `nl${useId().replace(/[^A-Za-z0-9]/g, '')}`;
const url = (name: string): string => `url(#${uid}-${name})`;

const pairs = LOGO_PAIRS.map(([a, b]) => [ship(a, 'a'), ship(b, 'b')] as const);
const colors = [...new Set(pairs.flatMap((p) => p.map((s) => s.color)))].map((color) => ({ color, key: color.slice(1) }));
const widths = [1, TWIN_TRAIL_WIDTH].map((w) => ({ w, key: Math.round(w * 100), shapes: trailShapes(w) }));
const shapesOf = (w: number) => (widths.find((x) => x.w === w) ?? widths[0])!;
const shown = ref(pairs.map((_, i) => i === 0));

const FLY_MS = 1000;
const OUT_MS = 750;
const NEXT_DELAY = 250;
const HOLD_MS = 10000;
const SUB_DELAY = 400;
const EASE = [0.12, 0.8, 0.2, 1] as const;
const EASE_IN = 'cubic-bezier(0.55, 0, 0.9, 0.45)';

const svg = ref<SVGSVGElement>();
const anims = new Map<Element, Animation[]>();
let current = 0;
let timer = 0;

const tr = (x: number, y: number): string => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;

function run(owner: Element, el: Element, frames: Keyframe[], opt: KeyframeAnimationOptions): Animation {
  const a = el.animate(frames, { fill: 'both', ...opt });
  const list = anims.get(owner) ?? [];
  list.push(a);
  anims.set(owner, list);
  return a;
}

function reset(owner: Element): void {
  for (const a of anims.get(owner) ?? []) a.cancel();
  anims.delete(owner);
}

function pairEl(i: number): Element | undefined {
  return svg.value?.querySelectorAll('.pair')[i];
}

/** The box that cuts off the gliders: the nearest parent that clips, else the window. */
function clipBox(el: Element): { left: number; top: number; right: number; bottom: number } {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const st = getComputedStyle(p);
    if (st.overflowX !== 'visible' || st.overflowY !== 'visible') return p.getBoundingClientRect();
  }
  return { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
}

/**
 * How far the gliders fly, in logo units: from outside the visible box to their place,
 * or from their place out of it.
 */
function flyDistance(): number {
  const el = svg.value;
  const box = el?.getBoundingClientRect();
  if (!el || !box || box.width === 0) return 1150;
  const clip = clipBox(el);
  const k = box.width / LOGO_WIDTH;
  const top = box.top - LOGO_TOP * k;
  const margin = 150 * k;
  let far = 0;
  for (const s of pairs[0] ?? []) {
    const x = box.left + s.pos.x * k;
    const y = top + s.pos.y * k;
    // Back along the lane (lane a to the lower left, lane b to the upper right) to the nearer edge.
    // All pairs have the same places, and the way out is about as long as the way in.
    const toX = s.side > 0 ? x - clip.left + margin : clip.right - x + margin;
    const toY = s.side > 0 ? clip.bottom - y + margin : y - clip.top + margin;
    far = Math.max(far, Math.min(toX / Math.abs(LANE_DIR.x), toY / Math.abs(LANE_DIR.y)));
  }
  return Math.max(1150, far / k);
}

const rnd = randomSequence(11);
const between = (a: number, b: number): number => a + (b - a) * rnd();

function flicker(): Keyframe[] {
  const f: Keyframe[] = [];
  for (let i = 0; i < 9; i++) {
    f.push({ transform: `scale(${between(0.8, 1.14).toFixed(3)}, ${between(0.86, 1.08).toFixed(3)})`, opacity: between(0.55, 0.95) });
  }
  f.push(f[0] as Keyframe);
  return f;
}

function glowFlicker(): Keyframe[] {
  const f: Keyframe[] = [];
  for (let i = 0; i < 7; i++) f.push({ opacity: between(0.72, 1) });
  f.push(f[0] as Keyframe);
  return f;
}

/** Idle: the gliders float a little, the flames flicker, light pulses run back along the trails. */
function idle(p: Element, floatDelay: number): void {
  p.querySelectorAll('.float').forEach((el, i) => {
    const s = i === 0 ? 4 : -4;
    run(p, el, [{ transform: tr(0, 0) }, { transform: tr(LANE_NORMAL.x * s, LANE_NORMAL.y * s) }], {
      duration: 2600,
      delay: floatDelay,
      iterations: Infinity,
      direction: 'alternate',
      easing: 'ease-in-out',
      fill: 'backwards',
    });
  });
  p.querySelectorAll('.burn').forEach((el, i) =>
    run(p, el, flicker(), { duration: 1500 + i * 230, iterations: Infinity, easing: 'ease-in-out' }),
  );
  p.querySelectorAll('.glow').forEach((el, i) =>
    run(p, el, glowFlicker(), { duration: 2400 + i * 370, iterations: Infinity, easing: 'ease-in-out' }),
  );
  p.querySelectorAll('.flow').forEach((el) =>
    run(p, el, [{ transform: 'translateX(0)' }, { transform: `translateX(${-FLOW_PERIOD}px)` }], {
      duration: 640,
      iterations: Infinity,
      easing: 'linear',
    }),
  );
}

/** The pair flies in on its lanes and stops. Returns the time when the two pass each other, in ms. */
function flyIn(i: number, delay: number): number {
  const p = pairEl(i);
  if (!p) return 0;
  reset(p);
  shown.value[i] = true;
  const fly = flyDistance();
  const opt = { duration: FLY_MS, easing: `cubic-bezier(${EASE.join(', ')})`, delay };
  const [a, b] = [p.querySelector('.lane-a'), p.querySelector('.lane-b')];
  if (a) run(p, a, [{ transform: tr(-LANE_DIR.x * fly, -LANE_DIR.y * fly) }, { transform: tr(0, 0) }], opt);
  if (b) run(p, b, [{ transform: tr(LANE_DIR.x * fly, LANE_DIR.y * fly) }, { transform: tr(0, 0) }], opt);
  p.querySelectorAll('.stretch').forEach((el) => run(p, el, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], opt));
  idle(p, delay + FLY_MS);
  return delay + bezierTime(1 - LOGO_AHEAD / fly, EASE) * FLY_MS;
}

/** The pair speeds up and leaves, from where it is now. The trails get longer. */
function flyOut(i: number): void {
  const p = pairEl(i);
  if (!p) return;
  const fly = flyDistance() + TRAIL_LENGTH * 1.8;
  const opt = { duration: OUT_MS, easing: EASE_IN };
  const [a, b] = [p.querySelector('.lane-a'), p.querySelector('.lane-b')];
  if (a) run(p, a, [{ transform: tr(LANE_DIR.x * fly, LANE_DIR.y * fly) }], opt);
  if (b) run(p, b, [{ transform: tr(-LANE_DIR.x * fly, -LANE_DIR.y * fly) }], opt);
  let last: Animation | undefined;
  for (const el of p.querySelectorAll('.stretch')) last = run(p, el, [{ transform: 'scaleX(1.8)' }], opt);
  last?.finished.then(
    () => {
      reset(p);
      if (i !== current) shown.value[i] = false;
    },
    () => {},
  );
}

function next(): void {
  const old = current;
  current = (current + 1) % pairs.length;
  flyOut(old);
  flyIn(current, NEXT_DELAY);
  timer = window.setTimeout(next, NEXT_DELAY + FLY_MS + HOLD_MS);
}

function start(intro: boolean): void {
  const root = svg.value;
  const p = pairEl(0);
  if (!root || !p) return;
  if (intro) {
    const cross = flyIn(0, 0);
    const title = root.querySelector('.title');
    const sub = root.querySelector('.sub');
    if (title) {
      run(root, title, [{ opacity: 0, transform: 'scale(1.08)' }, { opacity: 1, transform: 'scale(1)' }], {
        duration: 650,
        delay: cross + 40,
        easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)',
      });
    }
    if (sub) {
      run(root, sub, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'translateY(0)' }], {
        duration: 600,
        delay: cross + SUB_DELAY,
        easing: 'ease-out',
      });
    }
  } else {
    idle(p, 0);
  }
  timer = window.setTimeout(next, (intro ? FLY_MS : 0) + HOLD_MS);
}

onMounted(() => {
  if (!props.animated || typeof Element.prototype.animate !== 'function') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  start(!introPlayed);
  introPlayed = true;
});

onBeforeUnmount(() => {
  window.clearTimeout(timer);
  for (const owner of [...anims.keys()]) reset(owner);
});
</script>

<template>
  <svg ref="svg" class="logo" :viewBox="LOGO_VIEWBOX" role="img" aria-label="NightLane – race across screens">
    <defs>
      <!-- Blur for the gliders, in the frame of the group that moves. -->
      <filter :id="`${uid}-glow`" filterUnits="userSpaceOnUse" x="-400" y="-400" width="1740" height="1440">
        <feGaussianBlur stdDeviation="10" />
      </filter>
      <!-- Blur for trails and flames: a box around each shape. -->
      <filter :id="`${uid}-tglow`" x="-0.2" y="-1.5" width="1.4" height="4">
        <feGaussianBlur stdDeviation="10" />
      </filter>
      <filter :id="`${uid}-halo`" filterUnits="userSpaceOnUse" x="0" y="0" width="940" height="640">
        <feGaussianBlur stdDeviation="9" />
      </filter>
      <linearGradient :id="`${uid}-flow`" gradientUnits="userSpaceOnUse" x1="0" :x2="FLOW_PERIOD" y1="0" y2="0" spreadMethod="repeat">
        <stop offset="0" stop-color="#fff" stop-opacity="0" />
        <stop offset="0.5" stop-color="#fff" stop-opacity="0.38" />
        <stop offset="1" stop-color="#fff" stop-opacity="0" />
      </linearGradient>
      <linearGradient :id="`${uid}-fade`" gradientUnits="userSpaceOnUse" :x1="-TRAIL_LENGTH" x2="0" y1="0" y2="0">
        <stop offset="0" stop-color="#fff" stop-opacity="0" />
        <stop offset="0.6" stop-color="#fff" stop-opacity="0.45" />
        <stop offset="1" stop-color="#fff" stop-opacity="1" />
      </linearGradient>
      <linearGradient :id="`${uid}-core`" gradientUnits="userSpaceOnUse" :x1="-TRAIL_LENGTH * 0.55" x2="0" y1="0" y2="0">
        <stop offset="0" stop-color="#fff" stop-opacity="0" />
        <stop offset="1" stop-color="#fff" stop-opacity="0.9" />
      </linearGradient>
      <template v-for="c in colors" :key="c.key">
        <linearGradient :id="`${uid}-glow-${c.key}`" gradientUnits="userSpaceOnUse" :x1="-TRAIL_LENGTH" x2="0" y1="0" y2="0">
          <stop offset="0" :stop-color="c.color" stop-opacity="0" />
          <stop offset="1" :stop-color="c.color" stop-opacity="0.85" />
        </linearGradient>
        <linearGradient :id="`${uid}-main-${c.key}`" gradientUnits="userSpaceOnUse" :x1="-TRAIL_LENGTH" x2="0" y1="0" y2="0">
          <stop offset="0" :stop-color="c.color" stop-opacity="0" />
          <stop offset="0.55" :stop-color="c.color" stop-opacity="0.75" />
          <stop offset="1" :stop-color="c.color" stop-opacity="1" />
        </linearGradient>
        <linearGradient :id="`${uid}-flame-${c.key}`" gradientUnits="userSpaceOnUse" x1="-74" x2="0" y1="0" y2="0">
          <stop offset="0" :stop-color="c.color" stop-opacity="0" />
          <stop offset="0.55" :stop-color="c.color" stop-opacity="0.55" />
          <stop offset="1" stop-color="#fff" stop-opacity="0.9" />
        </linearGradient>
      </template>
      <!-- The light pulses show only where the trail is. -->
      <mask
        v-for="w in widths"
        :id="`${uid}-mask-${w.key}`"
        :key="w.key"
        maskUnits="userSpaceOnUse"
        :x="-TRAIL_LENGTH - 10"
        y="-40"
        :width="TRAIL_LENGTH + 20"
        height="80"
      >
        <path :d="w.shapes.main" :fill="url('fade')" />
      </mask>
    </defs>

    <g v-for="(pair, i) in pairs" v-show="shown[i]" :key="i" class="pair">
      <g v-for="(s, j) in pair" :key="j" :class="j === 0 ? 'lane-a' : 'lane-b'">
        <g class="float">
          <g :transform="s.frame">
            <g v-for="(t, k) in s.trails" :key="k" :transform="`translate(0 ${t.y.toFixed(2)})`">
              <g class="stretch">
                <path class="glow" :d="shapesOf(t.width).shapes.glow" :fill="url(`glow-${s.color.slice(1)}`)" :filter="url('tglow')" />
                <path :d="shapesOf(t.width).shapes.main" :fill="url(`main-${s.color.slice(1)}`)" />
                <path :d="shapesOf(t.width).shapes.core" :fill="url('core')" />
                <g :mask="url(`mask-${shapesOf(t.width).key}`)">
                  <rect
                    class="flow"
                    :x="-TRAIL_LENGTH - 10"
                    y="-20"
                    :width="TRAIL_LENGTH + 10 + 2 * FLOW_PERIOD"
                    height="40"
                    :fill="url('flow')"
                  />
                </g>
              </g>
              <g class="burn">
                <path :d="shapesOf(t.width).shapes.flame" :fill="url(`flame-${s.color.slice(1)}`)" :filter="url('tglow')" opacity="0.8" />
                <path :d="shapesOf(t.width).shapes.flame" :fill="url(`flame-${s.color.slice(1)}`)" />
              </g>
            </g>
          </g>
          <g :filter="url('glow')" opacity="0.55">
            <g :transform="s.body">
              <path :d="s.vehicle.body" :fill="s.color" />
              <path :d="s.vehicle.engines" :fill="s.color" />
            </g>
          </g>
          <g :transform="s.body">
            <path v-if="s.vehicle.wing" :d="s.vehicle.wing" :fill="s.dark" />
            <path :d="s.vehicle.body" :fill="s.color" />
            <path v-if="s.vehicle.panel" :d="s.vehicle.panel" :fill="s.dark" fill-opacity="0.7" />
            <path :d="s.vehicle.cockpit" :fill="LOGO_BG" fill-opacity="0.62" />
            <path
              v-if="s.vehicle.line"
              :d="s.vehicle.line"
              fill="none"
              stroke="#fff"
              stroke-opacity="0.35"
              stroke-width="0.8"
              stroke-linecap="round"
            />
            <path :d="s.vehicle.engines" fill="#fff" />
            <circle v-for="(l, k) in s.vehicle.lights" :key="k" :cx="l.x" :cy="l.y" r="1.6" fill="#fff3d6" />
          </g>
        </g>
      </g>
    </g>

    <g class="title">
      <!-- A dark halo keeps the title readable over the trails. -->
      <path
        :d="LOGO_TITLE"
        :fill="LOGO_BG"
        :stroke="LOGO_BG"
        stroke-width="18.9"
        stroke-linejoin="round"
        opacity="0.85"
        :filter="url('halo')"
      />
      <path :d="LOGO_TITLE" fill="#eef2fc" />
    </g>
    <g class="sub"><path :d="LOGO_SUBTITLE" fill="#8a97b4" /></g>
  </svg>
</template>

<style scoped>
.logo {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}
.title,
.sub {
  transform-box: fill-box;
  transform-origin: center;
}
</style>
