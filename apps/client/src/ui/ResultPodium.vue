<script setup lang="ts">
import type { TrackChoice } from '@nightlane/shared';
import { playerColor, playerColorAlpha } from '../game/colors.ts';
import type { TotalLine } from '../game/result.ts';
import GliderIcon from './GliderIcon.vue';
import TrackPicture from './TrackPicture.vue';

/**
 * End of a Grand Prix (KONZEPT.md, section 4.5): the first three gliders stand
 * on a podium, the others are in a list below it. Confetti in the color of the
 * winner falls for a short time.
 */
const props = defineProps<{
  lines: readonly TotalLine[];
  tracks: readonly TrackChoice[];
  vehicleOf: (line: TotalLine) => number;
  /** From 0 to 1: the points of the last race count up. */
  rise: number;
}>();

/** The winner stands in the middle, the second one on the left. */
const ORDER = [1, 0, 2] as const;
const CONFETTI = 28;

const points = (l: TotalLine): number => Math.round(l.points - l.gained * (1 - props.rise));
const style = (l: TotalLine): Record<string, string> => ({ '--c': playerColor(l.color), '--soft': playerColorAlpha(l.color, 0.26), '--edge': playerColorAlpha(l.color, 0.7) });
const winner = props.lines[0];
/** Always the same mix of places, sizes and times. */
const confetti = Array.from({ length: CONFETTI }, (_, i) => ({
  left: `${(i * 37) % 100}%`,
  width: `${3 + (i % 3)}px`,
  height: `${9 + ((i * 7) % 10)}px`,
  background: i % 3 === 0 || !winner ? '#fff' : playerColor(winner.color),
  animationDelay: `${((i * 53) % 30) / 10}s`,
}));
</script>

<template>
  <div class="podium">
    <div class="confetti" aria-hidden="true"><i v-for="(c, i) in confetti" :key="i" :style="c" /></div>
    <div class="tracks" aria-hidden="true"><TrackPicture v-for="(t, k) in tracks" :key="k" :class="t.difficulty" :picture="t.picture" /></div>
    <div class="steps">
      <template v-for="i in ORDER" :key="i">
        <div v-if="lines[i]" class="step" :class="`p${i + 1}`" :style="style(lines[i])">
          <span class="ship" aria-hidden="true"><GliderIcon :vehicle="vehicleOf(lines[i])" :color="playerColor(lines[i].color)" /></span>
          <span class="name">{{ lines[i].name }}</span>
          <span class="box">
            <span class="place">{{ lines[i].place }}</span>
            <b>{{ points(lines[i]) }}</b>
          </span>
        </div>
      </template>
    </div>
    <ol v-if="lines.length > 3" class="rest" start="4">
      <li v-for="l in lines.slice(3)" :key="l.player" :class="{ me: l.me }" :style="style(l)">
        <span class="place">{{ l.place }}</span>
        <GliderIcon class="small" :vehicle="vehicleOf(l)" :color="playerColor(l.color)" />
        <span class="name">{{ l.name }}</span>
        <b>{{ points(l) }}</b>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.podium {
  --box: 122px;
  --ship: 92px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.tracks {
  display: flex;
  justify-content: center;
  gap: 18px;
}
.tracks > * {
  --track-line: 2;
  width: 24px;
  height: 24px;
}
.easy {
  color: #5fe08a;
}
.medium {
  color: #ffc53d;
}
.hard {
  color: #ff7a6e;
}
.steps {
  display: flex;
  justify-content: center;
  align-items: flex-end;
  gap: 6px;
}
.step {
  flex: 1;
  min-width: 0;
  max-width: 130px;
  display: flex;
  flex-direction: column;
  align-items: center;
}
/* The glider stands upright, with its nose up. */
.ship {
  display: grid;
  place-items: center;
  height: calc(var(--ship) * 0.72);
}
.ship .glider {
  width: calc(var(--ship) * 0.72);
  height: calc(var(--ship) * 0.36);
  transform: rotate(-90deg);
  filter: drop-shadow(0 0 7px var(--edge));
}
.p1 .ship {
  height: var(--ship);
}
.p1 .ship .glider {
  width: var(--ship);
  height: calc(var(--ship) / 2);
}
.name {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 14px;
  font-weight: 700;
  color: var(--c);
}
.box {
  width: 100%;
  height: var(--box);
  margin-top: 6px;
  padding-top: 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  overflow: hidden;
  border: 1.5px solid var(--edge);
  border-bottom: none;
  border-radius: 12px 12px 0 0;
  background: linear-gradient(var(--soft), #0a1020);
  animation: podium-up 0.7s 0.5s cubic-bezier(0.3, 0, 0.2, 1) backwards;
}
.p2 .box {
  height: calc(var(--box) * 0.8);
  animation-delay: 0.25s;
}
.p3 .box {
  height: calc(var(--box) * 0.62);
  animation-delay: 0s;
}
.box .place {
  font-size: 14px;
  font-weight: 700;
  line-height: 1.2;
  color: #c3cde3;
}
.box b {
  font-size: 28px;
  font-weight: 800;
  line-height: 1.15;
}
.p1 .box b {
  font-size: 38px;
}
@keyframes podium-up {
  from {
    height: 0;
    padding-top: 0;
    opacity: 0;
  }
}
.rest {
  list-style: none;
  margin: 0;
  padding: 3px 0;
  border-radius: 12px;
  background: #0f1522;
  overflow: hidden;
}
.rest li {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 32px;
  padding: 0 14px;
}
.rest li.me {
  background: var(--soft);
}
.rest .place {
  font-size: 14px;
  font-weight: 700;
}
.rest .small {
  flex: none;
  width: 34px;
  height: 17px;
}
.rest .name {
  flex: 1;
  min-width: 0;
}
.rest b {
  font-size: 17px;
  font-weight: 800;
}
.confetti {
  position: fixed;
  z-index: 1;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}
.confetti i {
  position: absolute;
  top: -24px;
  border-radius: 2px;
  opacity: 0.8;
  /* Three times, then the screen is quiet. */
  animation: confetti-fall 3.2s linear 3 backwards;
}
@keyframes confetti-fall {
  to {
    transform: translateY(calc(100vh + 40px)) rotate(300deg);
  }
}

/* Low phones held upright: a lower podium, so six players and the buttons fit. */
@media (orientation: portrait) and (max-height: 619px) {
  .podium {
    --box: 92px;
    --ship: 72px;
    gap: 8px;
  }
  .p1 .box b {
    font-size: 32px;
  }
  .p3 .box b {
    font-size: 24px;
  }
  .rest li {
    height: 27px;
  }
}

/* Lying across: the list is next to the podium, the gliders lie. */
@media (orientation: landscape) {
  .podium {
    --box: 108px;
    --ship: 72px;
    position: relative;
    flex-direction: row;
    align-items: flex-end;
    justify-content: center;
    gap: 16px;
  }
  .tracks {
    position: absolute;
    top: 0;
    right: 0;
  }
  .steps {
    flex: 1;
    min-width: 0;
    max-width: 420px;
  }
  .ship,
  .p1 .ship {
    height: 34px;
  }
  .ship .glider,
  .p1 .ship .glider {
    width: 60px;
    height: 30px;
    transform: none;
  }
  .rest {
    flex: none;
    width: 230px;
  }
}
@media (orientation: landscape) and (max-height: 379px) {
  .podium {
    --box: 98px;
    gap: 12px;
  }
  .rest {
    width: 196px;
  }
  .rest li {
    gap: 8px;
    padding: 0 12px;
  }
}
@media (orientation: landscape) and (min-height: 560px) {
  .podium {
    --box: 170px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .box {
    animation: none;
  }
  .confetti {
    display: none;
  }
}
</style>
