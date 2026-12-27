<script setup lang="ts">
import { computed } from 'vue';
import type { GrandPrixRace } from '@nightlane/shared';
import { formatTime } from '../game/game.ts';
import { HUD_SIZES, type HudSize } from '../game/hud.ts';
import type { NetHudState } from '../game/netGame.ts';
import Tacho from './Tacho.vue';

const props = defineProps<{
  hud: NetHudState;
  stats: boolean;
  /** The first race on this device: show how to drive before the start (KONZEPT.md, section 5, step 5). */
  firstRace: boolean;
  /** Only in a Grand Prix: which race this is. It shows before the start (KONZEPT.md, section 4.5). */
  grandPrix?: GrandPrixRace | undefined;
}>();

const count = computed(() => Math.ceil(props.hud.countdown));
const form = computed(() => props.hud.placement.form);
/** Position and size of the HUD: in a free area of the screen, next to the road (KONZEPT.md, section 8.4). */
const box = computed(() => {
  const p = props.hud.placement;
  const size = HUD_SIZES.find((s) => s.form === p.form) as HudSize;
  return { left: `${p.x}px`, top: `${p.y}px`, width: `${size.width}px`, height: `${size.height}px`, '--c': props.hud.color };
});
const lapLabel = computed(() => {
  const h = props.hud;
  const lap = Math.min(h.laps + 1, h.totalLaps);
  return lap === h.totalLaps && h.totalLaps > 1 ? 'Letzte Runde' : `Runde ${lap}/${h.totalLaps}`;
});
/** The lap time. Right after a lap, for a short time, the time of that lap. */
const timeText = computed(() => props.hud.flash?.text ?? formatTime(props.hud.lapTime));
const repair = computed(() => {
  const h = props.hud;
  return `Angeschlagen · ${form.value === 'narrow' ? 'Rep.' : 'Reparatur'} ${h.cleanLaps}/${h.repairLaps}`;
});
/**
 * The countdown goes into the larger part of the screen above or below the HUD,
 * so it does not cover the HUD. On a phone that lies across, there is more
 * space next to the HUD.
 */
const countdownStyle = computed(() => {
  const p = props.hud.placement;
  const size = HUD_SIZES.find((s) => s.form === p.form) as HudSize;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const above = p.y;
  const below = height - p.y - size.height;
  const block = (props.firstRace && props.hud.beforeStart ? 256 : 180) + (props.grandPrix && props.hud.beforeStart ? 28 : 0);
  const before = p.x;
  const after = width - p.x - size.width;
  if (Math.max(above, below) < block && Math.max(before, after) > 280) {
    const left = before > after ? before / 2 : width - after / 2;
    return { color: props.hud.color, left: `${Math.round(left)}px`, top: `${Math.max(0, Math.round((height - block) / 2))}px` };
  }
  const top = above > below ? (above - block) / 2 : p.y + size.height + (below - block) / 2;
  return { color: props.hud.color, top: `${Math.max(0, Math.round(top))}px` };
});

function slipColor(color: string, slip: number): string {
  const p = Math.round(Math.min(1, slip) * 100);
  return `color-mix(in oklab, #ff2a2a ${p}%, ${color})`;
}
</script>

<template>
  <!-- The own color all the time: a thin glowing frame at the screen edge. Brighter in the countdown. -->
  <div v-if="hud.car >= 0" class="frame" :class="{ strong: hud.countdown > 0 }" :style="{ '--c': hud.color }" />
  <div class="hud">
    <div v-if="hud.car >= 0" class="me" :class="form" :style="box">
      <template v-if="form === 'small'">
        <!-- No free area on this screen: a small box at the place with the least road. -->
        <div class="line">
          <i class="dot" />
          <b>P{{ hud.place }}<small>/{{ hud.placeCount }}</small></b>
          <span v-if="hud.flash" class="flash" :class="{ best: hud.flash.best }">{{ hud.flash.text }}</span>
          <span v-else-if="hud.finished" class="done">Im Ziel</span>
          <span v-else>· {{ Math.min(hud.laps + 1, hud.totalLaps) }}/{{ hud.totalLaps }}</span>
        </div>
        <div class="line">
          <span class="kmh">{{ Math.round(hud.kmh) }}<small>km/h</small></span>
          <span v-if="hud.shieldMax > 0 && !hud.finished" class="mini-shields" :class="{ damaged: hud.damaged }">
            <svg v-for="n in hud.shieldMax" :key="n" viewBox="0 0 12 14" :class="{ full: !hud.damaged && n <= hud.shield }">
              <path d="M6 1L11 3V7C11 10 8.8 12.2 6 13C3.2 12.2 1 10 1 7V3Z" />
            </svg>
          </span>
        </div>
        <div class="slip">
          <i :style="{ width: `${hud.slip * 100}%`, background: slipColor(hud.color, hud.slip) }" />
        </div>
      </template>

      <template v-else>
        <div class="who">
          <i class="dot" />
          <span>{{ hud.name || 'Du' }}</span>
        </div>
        <div class="main">
          <Tacho
            :kmh="hud.kmh"
            :top="hud.kmhTop"
            :limit="hud.kmhLimit"
            :slip="hud.slip"
            :color="hud.color"
            :shield="hud.shield"
            :shield-max="hud.finished ? 0 : hud.shieldMax"
            :damaged="hud.damaged"
          />
          <div class="info">
            <div class="place">P{{ hud.place }}<small>/{{ hud.placeCount }}</small></div>
            <!-- In the finish the note stays small, so it does not hide the track of the others. -->
            <div v-if="hud.finished" class="lap done">Im Ziel</div>
            <div v-else class="lap">{{ lapLabel }}</div>
            <div class="time" :class="{ best: hud.flash?.best }">{{ timeText }}</div>
          </div>
        </div>
        <div v-if="hud.damaged && !hud.finished" class="damaged">{{ repair }}</div>
      </template>
    </div>

    <div v-if="hud.countdown > 0" class="countdown" :style="countdownStyle">
      <div v-if="grandPrix && hud.beforeStart" class="which">Rennen {{ grandPrix.race }} von {{ grandPrix.races }}</div>
      {{ count }}
      <div v-if="hud.car >= 0 && hud.beforeStart" class="youare">Du bist {{ hud.colorName }}</div>
      <div v-if="hud.car >= 0 && hud.beforeStart && firstRace" class="howto">
        <b>Drücken</b> = Gas<br />
        Vor der Kurve <b>loslassen</b>
      </div>
    </div>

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
.hud {
  position: fixed;
  inset: 0;
  pointer-events: none;
}
.me {
  position: absolute;
  display: flex;
  flex-direction: column;
  gap: 4px;
  line-height: 1.15;
  text-shadow: 0 1px 6px #000;
}
.dot {
  flex: none;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: var(--c);
  box-shadow: 0 0 10px var(--c);
}
.who {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 20px;
  font-size: 14px;
  font-weight: 700;
  color: var(--c);
  white-space: nowrap;
}
.who span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.main {
  display: flex;
  align-items: center;
  gap: 12px;
}
.info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.place {
  font-size: 38px;
  font-weight: 800;
  line-height: 1;
}
.place small,
.line small {
  font-size: 0.42em;
  font-weight: 700;
  color: #a9b5cf;
}
.lap {
  font-size: 12px;
  color: #a9b5cf;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  white-space: nowrap;
}
.lap.done {
  font-weight: 800;
  color: var(--c);
}
.time {
  font-size: 21px;
  font-weight: 700;
  white-space: nowrap;
}
.time.best,
.flash.best {
  color: var(--good);
}
.damaged {
  padding-left: 6px;
  font-size: 12px;
  color: #ffaa3c;
  white-space: nowrap;
  animation: blink 1.6s ease-in-out infinite;
}
@keyframes blink {
  50% {
    opacity: 0.45;
  }
}

/* Narrow: the tacho on top. Under it place and time, then the lap. */
.narrow .main {
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
}
.narrow :deep(.tacho) {
  align-self: center;
}
.narrow .info {
  display: grid;
  grid-template-columns: auto 1fr;
  grid-template-areas:
    'place time'
    'lap lap';
  align-items: baseline;
  gap: 2px 8px;
}
.narrow .place {
  grid-area: place;
  font-size: 30px;
}
.narrow .time {
  grid-area: time;
  font-size: 20px;
  text-align: right;
}
.narrow .lap {
  grid-area: lap;
}
.narrow .damaged {
  padding-left: 0;
  font-size: 11px;
}

/* Small: a box, because it can cover a part of the road. */
.small {
  gap: 5px;
  padding: 8px 10px 10px;
  border-radius: 10px;
  background: rgba(5, 8, 15, 0.78);
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--c) 55%, transparent);
}
.line {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #a9b5cf;
  white-space: nowrap;
}
.line b {
  font-size: 14px;
  font-weight: 800;
  color: var(--text);
}
.line .done {
  font-weight: 800;
  color: var(--c);
}
.line .flash {
  font-weight: 700;
  color: var(--text);
}
.kmh {
  font-size: 24px;
  font-weight: 800;
  line-height: 1;
  color: var(--text);
}
.kmh small {
  margin-left: 3px;
  font-size: 11px;
  font-weight: 600;
}
.mini-shields {
  display: flex;
  gap: 2px;
  margin-left: auto;
}
.mini-shields svg {
  width: 9px;
  height: 11px;
  fill: none;
  stroke: rgba(143, 163, 199, 0.45);
  stroke-width: 1.2;
}
.mini-shields svg.full {
  fill: var(--c);
  stroke: var(--c);
}
.mini-shields.damaged svg {
  stroke: #ffaa3c;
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

.youare {
  margin-top: 4px;
  font-size: 22px;
  white-space: nowrap;
}
.countdown {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  text-align: center;
  font-size: 120px;
  font-weight: 800;
  line-height: 1.2;
  text-shadow: 0 0 24px currentColor;
}
.which {
  margin-bottom: -8px;
  font-size: 20px;
  line-height: 28px;
  font-weight: 700;
  white-space: nowrap;
  color: var(--text);
  text-shadow: none;
}
.howto {
  width: max-content;
  margin: 12px auto 0;
  padding: 8px 16px;
  border-radius: 12px;
  background: rgba(5, 8, 15, 0.8);
  font-size: 18px;
  font-weight: 500;
  line-height: 1.4;
  text-shadow: none;
  color: var(--text);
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
</style>
