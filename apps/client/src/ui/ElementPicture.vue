<script setup lang="ts">
import { computed } from 'vue';
import type { TrackElements } from '@nightlane/shared';
import { playerColor } from '../game/colors.ts';
import GliderIcon from './GliderIcon.vue';

/**
 * Small moving picture of a track element (KONZEPT.md, sections 7.5 and 8.5).
 * It has the look of the race: the same road, curbs and rails, with two
 * gliders. If the element is off or the player wants less motion, the gliders
 * stand still at a place that explains the element.
 */
const props = defineProps<{ kind: keyof TrackElements; on: boolean }>();

const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const moving = computed(() => props.on && !still);

const FIRST = { vehicle: 5, color: playerColor(0) };
const SECOND = { vehicle: 0, color: playerColor(1) };

// Banked curve: a U-turn with its bend on the left. The race shows it straight
// from above. Here the view is a bit from the side, so that the slope is visible.
const BEND = { x: 60, y: 60, inner: 12, outer: 46, squash: 0.8, height: 26 };
const STEPS = 16;
const BANDS = 5;
const PARTS = 12;
/** Point of the bend at t (0: top end, 1: lower end) and w (0: inner edge, 1: outer edge of the road). */
function bend(t: number, w: number, high = true): string {
  const r = BEND.inner + (BEND.outer - BEND.inner) * w;
  const a = Math.PI * t;
  const up = high ? BEND.height * w ** 1.3 * Math.sin(a) ** 1.5 : 0;
  return `${(BEND.x - r * Math.sin(a)).toFixed(1)} ${(BEND.y - r * Math.cos(a) * BEND.squash - up).toFixed(1)}`;
}
const along = (w: number, from = 0, to = 1, high = true): string[] => Array.from({ length: STEPS + 1 }, (_, k) => bend(from + ((to - from) * k) / STEPS, w, high));
/** Area between two lines along the bend. */
const area = (a: string[], b: string[]): string => `M${a.join('L')}L${[...b].reverse().join('L')}Z`;
/** A line along the whole U-turn. */
const uTurn = (w: number): string => {
  const y = (BEND.inner + (BEND.outer - BEND.inner) * w) * BEND.squash;
  return `M144 ${BEND.y - y}L${along(w).join('L')}L144 ${BEND.y + y}`;
};
const banked = {
  straights: [-1, 1].map((side) => `M60 ${BEND.y + side * BEND.inner * BEND.squash}H144V${BEND.y + side * BEND.outer * BEND.squash}H60Z`),
  wall: area(along(1), along(1, 0, 1, false)),
  posts: [0.45, 0.55, 0.65, 0.75, 0.85].map((t) => `M${bend(t, 1)}L${bend(t, 1, false)}`),
  road: area(along(0), along(1)),
  /** The road gets lighter to the outer edge, as in the race, and to the highest place. */
  light: Array.from({ length: BANDS * PARTS }, (_, i) => {
    const k = i % BANDS;
    const n = Math.floor(i / BANDS);
    return { d: area(along(k / BANDS, n / PARTS, (n + 1) / PARTS), along((k + 1) / BANDS, n / PARTS, (n + 1) / PARTS)), light: (0.45 * (k + 0.5) * Math.sin((Math.PI * (n + 0.5)) / PARTS)) / BANDS };
  }),
  curbs: Array.from({ length: PARTS }, (_, n) => area(along(0.89, n / PARTS, (n + 1) / PARTS), along(1, n / PARTS, (n + 1) / PARTS))),
  edges: [uTurn(0), uTurn(1)],
};
const OUTER = uTurn(0.66);
const INNER = uTurn(0.26);

// Crossing and bridge: both roads go through the middle of the picture, each in
// its own group, so that a road is always the line y = 0.
const DOWN = 'translate(60 50) rotate(45)';
const UP = 'translate(60 50) rotate(-45)';
const ROAD = 'M-115 0H115';
const DECK = 'M-29 0H29';
/** After the collision the gliders leave the road to different sides. */
const crash = (side: number): string => `M-115 0H-10L26 ${36 * side}`;
const CRASH_TIMES = { keyTimes: '0;0.42;0.64;1', dur: '3.2s', repeatCount: 'indefinite' };
</script>

<template>
  <svg class="picture" viewBox="0 0 120 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <template v-if="kind === 'banked'">
      <path v-for="d in banked.straights" :key="d" class="flat" :d="d" />
      <path class="wall" :d="banked.wall" />
      <path v-for="d in banked.posts" :key="d" class="post" :d="d" />
      <path class="flat" :d="banked.road" />
      <path v-for="b in banked.light" :key="b.d" class="light" :d="b.d" :fill-opacity="b.light" />
      <path v-for="(d, i) in banked.curbs" :key="d" class="curb" :class="{ red: i % 2 === 0 }" :d="d" />
      <path v-for="d in banked.edges" :key="d" class="side" :d="d" />
      <path class="lane" :d="INNER" :stroke="SECOND.color" />
      <path class="lane" :d="OUTER" :stroke="FIRST.color" />
      <template v-if="moving">
        <g>
          <animateMotion :path="INNER" dur="1.9s" begin="-0.7s" repeatCount="indefinite" rotate="auto" />
          <GliderIcon v-bind="SECOND" x="-14" y="-7" width="28" height="14" />
        </g>
        <g>
          <animateMotion :path="OUTER" dur="1.9s" repeatCount="indefinite" rotate="auto" />
          <GliderIcon v-bind="FIRST" x="-14" y="-7" width="28" height="14" />
        </g>
      </template>
      <template v-else>
        <g transform="translate(88 44) rotate(180)"><GliderIcon v-bind="SECOND" x="-14" y="-7" width="28" height="14" /></g>
        <g transform="translate(29 41) rotate(100)"><GliderIcon v-bind="FIRST" x="-14" y="-7" width="28" height="14" /></g>
      </template>
    </template>

    <template v-else>
      <path class="block" d="M60 21L82 -4H38zM60 79L82 104H38zM31 50L4 24V76zM89 50L116 24V76z" />
      <g :transform="DOWN"><path class="edge" :d="ROAD" /></g>
      <g :transform="UP"><path class="edge" :d="ROAD" /></g>
      <g :transform="DOWN">
        <path class="road" :d="ROAD" />
        <path class="lane" :d="ROAD" :stroke="FIRST.color" />
      </g>
      <g :transform="UP">
        <path class="road" :d="ROAD" />
        <path class="lane" :d="ROAD" :stroke="SECOND.color" />
      </g>

      <template v-if="kind === 'cross'">
        <g :transform="DOWN"><path class="lane" :d="ROAD" :stroke="FIRST.color" /></g>
        <g v-for="(g, i) in [FIRST, SECOND]" :key="i" :transform="i === 0 ? DOWN : UP">
          <g v-if="moving">
            <animateMotion :path="crash(i === 0 ? 1 : -1)" keyPoints="0;0.665;1;1" calcMode="linear" v-bind="CRASH_TIMES" />
            <animate attributeName="opacity" values="1;1;0;0" v-bind="CRASH_TIMES" />
            <g>
              <animateTransform attributeName="transform" type="rotate" :values="`0;0;${i === 0 ? 400 : -400};${i === 0 ? 400 : -400}`" v-bind="CRASH_TIMES" />
              <GliderIcon v-bind="g" x="-14" y="-7" width="28" height="14" />
            </g>
          </g>
          <g v-else transform="translate(-21 0)"><GliderIcon v-bind="g" x="-14" y="-7" width="28" height="14" /></g>
        </g>
        <g transform="translate(60 50)">
          <path class="burst" d="M0 -17L4 -6L14 -12L8 -2L19 0L8 3L13 13L3 7L0 18L-4 7L-13 12L-8 3L-19 0L-8 -3L-13 -12L-4 -6Z">
            <template v-if="moving">
              <animate attributeName="opacity" values="0;0;1;0;0" keyTimes="0;0.41;0.44;0.64;1" dur="3.2s" repeatCount="indefinite" />
              <animateTransform attributeName="transform" type="scale" values="0.3;0.3;1;1.5;1.5" keyTimes="0;0.41;0.46;0.64;1" dur="3.2s" repeatCount="indefinite" />
            </template>
          </path>
        </g>
      </template>

      <template v-else>
        <g :transform="DOWN">
          <g :transform="moving ? undefined : 'translate(-37 0)'">
            <animateMotion v-if="moving" :path="ROAD" dur="2.4s" repeatCount="indefinite" />
            <GliderIcon v-bind="FIRST" x="-14" y="-7" width="28" height="14" />
          </g>
        </g>
        <!-- The bridge with its shadow lies over the first glider. -->
        <g transform="translate(3 5)">
          <g :transform="UP"><path class="shadow" :d="DECK" /></g>
        </g>
        <g :transform="UP">
          <path class="deck" :d="DECK" />
          <path class="road" :d="DECK" />
          <path class="lane" :d="DECK" :stroke="SECOND.color" />
          <path class="rail" d="M-29 -18H29M-29 18H29" />
          <g :transform="moving ? undefined : 'translate(6 0)'">
            <animateMotion v-if="moving" :path="ROAD" dur="2.4s" repeatCount="indefinite" />
            <GliderIcon v-bind="SECOND" x="-14" y="-7" width="28" height="14" />
          </g>
        </g>
      </template>
    </template>
  </svg>
</template>

<style scoped>
.picture {
  display: block;
  width: 100%;
  height: 100%;
  background: #070b15;
}
path {
  fill: none;
}
.block {
  fill: #10182b;
}
.edge {
  stroke: #5d6f94;
  stroke-width: 33;
}
.road {
  stroke: #222c43;
  stroke-width: 31;
}
.lane {
  stroke-width: 1.2;
  stroke-opacity: 0.6;
}
.flat {
  fill: #222c43;
  /* No gaps between the areas. */
  stroke: #222c43;
  stroke-width: 0.5;
}
.light {
  fill: #ffc46b;
}
.wall {
  fill: #1a2338;
}
.post {
  stroke: #3f4f72;
  stroke-width: 1.5;
}
.curb {
  fill: #f2f2f2;
}
.curb.red {
  fill: #e5484d;
}
.side {
  stroke: #5d6f94;
}
.shadow {
  stroke: #000;
  stroke-width: 42;
  stroke-opacity: 0.5;
}
.deck {
  stroke: #0a0f1b;
  stroke-width: 38;
}
.rail {
  stroke: #c9d3e6;
  stroke-width: 2;
}
.burst {
  fill: #ffe2a8;
}
</style>
