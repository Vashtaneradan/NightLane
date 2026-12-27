<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { TrackChoice } from '@nightlane/shared';
import { playerColor, playerColorAlpha, playerColorOn } from '../game/colors.ts';
import { buildResult, buildTotal, type ResultLine, type TotalLine } from '../game/result.ts';
import type { Session } from '../net/session.ts';
import { CUP } from './cup.ts';
import GliderIcon from './GliderIcon.vue';
import ResultPodium from './ResultPodium.vue';
import { useRise } from './riseTo.ts';
import TrackPicture from './TrackPicture.vue';
import { trackShot } from './trackShot.ts';

/**
 * Result after the race as a photo finish (KONZEPT.md, section 5, step 7):
 * each player has a lane, the glider stands as far in front of the finish
 * line as it was behind the winner. Right of the line the time of the winner
 * and the time behind the winner for the others. Times never wrap. Behind
 * all of it, the track of this device from the end of the race, very dim.
 *
 * In a series of races (section 4.5) the gliders then drive on: the lanes
 * change to the overall order, and each glider stands as far as its points.
 * After the last race of a Grand Prix, the podium follows.
 */
const props = defineProps<{ session: Session }>();
const emit = defineEmits<{ leave: [] }>();
const st = props.session.state;

/** Background of the road. The lanes and the names use it too. */
const ROAD = '#0f1522';
/** Time of the photo finish before the overall ranking shows, in ms. Long enough to read the awards. */
const RACE_SHOW_MS = 5000;
/** Most tracks above the lanes. Many single races one after the other show only the last ones. */
const MOST_TRACKS = 6;

const board = computed(() => buildResult(st.result?.rows ?? [], st.you));
const isHost = computed(() => st.lobby?.players.find((p) => p.id === st.you)?.host === true);

/** A guest does not have to wait for the host: back to the start screen, like "Raum verlassen" in the lobby. */
function leave(): void {
  if (window.confirm('Raum verlassen?')) emit('leave');
}
/**
 * The next race starts right from here, when the devices that are connected now have a track.
 * Else, the lobby shows what is missing.
 */
const plan = computed(() => st.lobby?.plan ?? null);

function again(nextTrack: boolean): void {
  if (nextTrack) props.session.send({ t: 'track' });
  props.session.send({ t: 'start' });
}

// Overall ranking of the series, if there is one.
const series = computed(() => st.result?.series ?? null);
const grandPrix = computed(() => series.value?.grandPrix ?? null);
/** The Grand Prix has more races. */
const goesOn = computed(() => grandPrix.value !== null && grandPrix.value.race < grandPrix.value.races);
const total = computed(() => (st.result && series.value ? buildTotal(st.result.rows, series.value, st.you) : null));
const view = ref<'race' | 'total'>('race');
/** The lanes show the overall ranking. */
const showsTotal = computed(() => view.value === 'total' && total.value !== null);
const podium = computed(() => showsTotal.value && total.value?.final === true);
let timer: ReturnType<typeof setTimeout> | undefined;
onMounted(() => {
  if (total.value) timer = setTimeout(() => (view.value = 'total'), RACE_SHOW_MS);
});
onBeforeUnmount(() => clearTimeout(timer));
/** The player looks at one of the two. From then on, it does not change by itself. */
function show(next: 'race' | 'total'): void {
  clearTimeout(timer);
  view.value = next;
}
const rise = useRise(() => showsTotal.value, 300, 900);

/** Track of the next race of the Grand Prix, from the devices that are connected now. */
const nextTracks = computed<TrackChoice[]>(() => {
  const p = plan.value;
  if (!goesOn.value || !p?.ok) return [];
  return p.grandPrix.slice(grandPrix.value?.race).flatMap((i) => p.choices[i] ?? []);
});
/** Tracks above the lanes: the ones of the races so far, and in a Grand Prix the ones that still come. */
const tracks = computed(() => [
  ...(series.value?.tracks ?? []).slice(-MOST_TRACKS).map((track) => ({ track, done: true })),
  ...nextTracks.value.map((track) => ({ track, done: false })),
]);
/** The lanes have a mark after each race, when each one has its track above them. */
const parts = computed(() => (tracks.value.length === (total.value?.races ?? total.value?.race) ? tracks.value.length : 0));

const label = computed(() => {
  const gp = grandPrix.value;
  if (gp) return podium.value ? 'Grand Prix' : `Rennen ${gp.race} von ${gp.races}`;
  return showsTotal.value ? `${total.value?.race} Rennen` : `${st.lobby?.laps} Runden`;
});
const title = computed(() => (podium.value ? 'Gesamtsieg' : showsTotal.value ? 'Gesamt' : 'Zieleinlauf'));

/** The lobby ends a Grand Prix, and the points are gone. */
function toLobby(): void {
  if (goesOn.value && plan.value?.ok && !window.confirm('Grand Prix beenden?')) return;
  props.session.send({ t: 'lobby' });
}

/** Glider of the player. Without a choice, the server uses the color index. */
function vehicleOf(line: { player: string; color: number }): number {
  return st.lobby?.players.find((p) => p.id === line.player)?.vehicle ?? line.color;
}

/** Each line of the race with its line of the overall ranking. */
const lines = computed(() => board.value.lines.map((race, row) => ({ race, total: total.value?.lines.find((t) => t.row === row) ?? null })));

function laneStyle(line: ResultLine, sum: TotalLine | null, row: number): Record<string, string | number> {
  const now = showsTotal.value ? sum : null;
  return {
    '--c': playerColor(line.color),
    '--glow': playerColorAlpha(line.color, 0.6),
    '--lane': now?.lane ?? line.lane ?? 1,
    '--shift': now ? now.place - 1 - row : 0,
    '--lane-line': playerColorAlpha(line.color, line.me ? 0.5 : 0.3),
    '--lane-bg': line.me ? playerColorOn(line.color, 0.12, ROAD) : ROAD,
  };
}
</script>

<template>
  <main class="result" :class="{ series: total !== null, total: showsTotal, 'grand-prix': grandPrix !== null }">
    <div v-if="trackShot" class="backdrop" :style="{ backgroundImage: `url(${trackShot})` }" aria-hidden="true" />
    <header class="head">
      <div class="title">
        <h1>{{ title }}</h1>
        <div class="label">{{ label }}</div>
      </div>
      <div v-if="total" class="views" role="group" aria-label="Ansicht">
        <button :aria-pressed="!showsTotal" aria-label="Zieleinlauf" title="Zieleinlauf" @click="show('race')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4M5 5h14v9H5" /><path class="fill" d="M5 5h3.5v3H5zM12 5h3.5v3H12zM8.5 8H12v3H8.5zM15.5 8H19v3h-3.5zM5 11h3.5v3H5zM12 11h3.5v3H12z" /></svg>
        </button>
        <button :aria-pressed="showsTotal" aria-label="Gesamtwertung" title="Gesamtwertung" @click="show('total')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="CUP" /></svg>
        </button>
      </div>
    </header>

    <ResultPodium v-if="podium && total" class="stand" :lines="total.lines" :tracks="tracks.map((t) => t.track)" :vehicle-of="vehicleOf" :rise="rise" />
    <template v-else>
      <div class="race">
        <div v-if="total" class="tracks" aria-hidden="true">
          <TrackPicture v-for="(t, k) in tracks" :key="k" :class="[t.track.difficulty, { open: !t.done }]" :picture="t.track.picture" />
        </div>
        <div class="road">
          <div v-if="total" class="marks" aria-hidden="true"><i v-for="k in Math.max(0, parts - 1)" :key="k" /></div>
          <div class="finish" aria-hidden="true" />
          <ol class="lanes">
            <li v-for="({ race: r, total: sum }, row) in lines" :key="r.player" :class="{ out: !r.finished && !showsTotal, me: r.me }" :style="laneStyle(r, sum, row)">
              <span class="line" aria-hidden="true" />
              <span v-if="r.finished || showsTotal" class="car" aria-hidden="true">
                <span class="trail" />
                <GliderIcon class="glider" :vehicle="vehicleOf(r)" :color="playerColor(r.color)" />
              </span>
              <span v-else class="dnf">nicht im Ziel</span>
              <span class="who">
                <span class="place">{{ showsTotal && sum ? sum.place : r.finished ? r.place : '–' }}</span>
                <span class="name">{{ r.name }}</span>
                <svg v-if="showsTotal && sum && sum.moved !== 0" class="moved" :class="{ up: sum.moved > 0 }" viewBox="0 0 10 8" role="img" :aria-label="sum.moved > 0 ? 'aufgestiegen' : 'abgestiegen'"><path d="M5 0l5 8H0z" /></svg>
              </span>
              <span v-if="showsTotal && sum" class="points">{{ Math.round(sum.points - sum.gained * (1 - rise)) }}</span>
              <span v-else-if="r.finished || sum" class="time">
                <span>{{ r.time }}</span>
                <b v-if="sum">+{{ sum.gained }}</b>
              </span>
            </li>
          </ol>
        </div>
      </div>

      <dl v-if="board.awards.length > 0" class="awards">
        <div v-for="a in board.awards" :key="a.title">
          <dt>{{ a.title }}</dt>
          <dd>
            <span class="names">
              <template v-for="(p, i) in a.players" :key="i">
                <span v-if="i > 0">, </span><span class="who-name" :style="{ color: playerColor(p.color) }">{{ p.name }}</span>
              </template>
            </span>
            <span class="value" :class="{ good: a.good }">{{ a.value }}</span>
          </dd>
        </div>
      </dl>
    </template>

    <div class="actions">
      <div v-if="!isHost" class="guest">
        <p class="wait">{{ plan?.ok ? 'Der Host startet das nächste Rennen.' : 'Der Host geht zurück zur Lobby.' }}</p>
        <button class="leave" @click="leave">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" /></svg>
          Verlassen
        </button>
      </div>
      <div v-else-if="plan?.ok && grandPrix" class="buttons">
        <button v-if="goesOn" class="primary next" @click="again(false)">
          <TrackPicture v-if="nextTracks[0]" class="picture" :picture="nextTracks[0].picture" />
          Nächstes Rennen
        </button>
        <button v-else class="primary" @click="session.send({ t: 'start', grandPrix: true })">Neuer Grand Prix</button>
        <button @click="toLobby">Lobby</button>
      </div>
      <div v-else-if="plan?.ok" class="buttons">
        <button class="primary" @click="again(false)">Revanche</button>
        <button v-if="plan.variants > 1" @click="again(true)">Nächste Strecke</button>
        <button @click="toLobby">Lobby</button>
      </div>
      <button v-else class="primary" @click="toLobby">Zurück zur Lobby</button>
    </div>
  </main>
</template>

<style scoped>
.result {
  /* Own stacking context: the backdrop goes behind the content, but in front of the page background. */
  position: relative;
  z-index: 0;
  height: 100%;
  overflow: auto;
  box-sizing: border-box;
  max-width: 460px;
  margin: 0 auto;
  /* Room for the sound and full screen buttons in the top right corner. */
  padding: max(60px, calc(env(safe-area-inset-top) + 52px)) max(20px, env(safe-area-inset-right))
    max(24px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left));
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: 1fr auto auto auto 1fr auto;
  grid-template-areas: '.' 'head' 'road' 'awards' '.' 'actions';
  white-space: nowrap;
}

/*
 * Track of this device, very dim and a little blurred. The image has the size
 * of the screen in the race, so the track stays where it was.
 */
.backdrop {
  position: fixed;
  z-index: -1;
  /* The blur makes the edges transparent: a little larger than the screen. */
  inset: -6px;
  background: center / cover no-repeat;
  filter: blur(2px);
  opacity: 0.14;
  pointer-events: none;
  animation: backdrop-dim 0.9s ease-out;
}

/* From the race screen to the result: the track gets dark, it does not go away. */
@keyframes backdrop-dim {
  from {
    opacity: 0.6;
  }
}

@media (prefers-reduced-motion: reduce) {
  .backdrop {
    animation: none;
  }
}

.head {
  grid-area: head;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  padding: 0 10px;
}

.title {
  display: flex;
  flex-direction: column-reverse;
  gap: 2px;
}

/* A flag for the race and a cup for the overall ranking. */
.views {
  flex: none;
  display: flex;
  gap: 3px;
  margin-right: -6px;
  padding: 3px;
  border-radius: 13px;
  background: #131c33;
}

.views button {
  width: 44px;
  min-height: 36px;
  padding: 7px 10px;
  border: none;
  color: #a9b7d3;
}

.views button[aria-pressed='true'] {
  background: #26355a;
  color: #fff;
}

.views svg {
  display: block;
  width: 24px;
  height: 22px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.views .fill {
  fill: currentColor;
  stroke: none;
}

.head h1 {
  margin: 0;
  font-size: 30px;
  font-weight: 800;
  letter-spacing: -0.01em;
}

.label {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted);
}

.race {
  --name-w: 128px;
  --time-w: 80px;
  --lane-h: 44px;
  --glider-w: 36px;
  --trail-w: 90px;
  /* The glider can go this far under the fading end of the name. */
  --under-name: 24px;
  /* From the nose of a glider at the start of its lane to the finish line. */
  --lane-from: calc(var(--name-w) - var(--under-name) + var(--glider-w));
  --lane-to: calc(var(--time-w) + 8px);
  grid-area: road;
  margin-top: 18px;
}

/* In a series: the time and the points of the race, then only the sum of the points. */
.series .race {
  --time-w: 104px;
}

/* The points need less room than the time, so the names get more. */
.total .race {
  --name-w: 138px;
  --time-w: 56px;
}

/* The tracks of the series above the lanes, each one above its part of the way. */
.tracks {
  display: flex;
  height: 0;
  margin: 0 var(--lane-to) 0 var(--lane-from);
  opacity: 0;
  transition:
    height 0.5s,
    opacity 0.4s;
}

.total .tracks {
  height: 32px;
  opacity: 1;
  transition-delay: 0s, 0.4s;
}

.tracks > * {
  --track-line: 2;
  flex: 1;
  min-width: 0;
  height: 22px;
  margin-top: 1px;
}

.tracks .easy {
  color: #5fe08a;
}

.tracks .medium {
  color: #ffc53d;
}

.tracks .hard {
  color: #ff7a6e;
}

.tracks .open {
  opacity: 0.35;
}

.marks {
  position: absolute;
  z-index: 2;
  inset: 0 var(--lane-to) 0 var(--lane-from);
  display: flex;
  opacity: 0;
  transition: opacity 0.4s;
}

.total .marks {
  opacity: 1;
  transition-delay: 0.4s;
}

.marks::after,
.marks i {
  content: '';
  flex: 1;
}

.marks i {
  border-right: 1.5px dashed rgba(143, 163, 199, 0.4);
}

/* The road: one lane for each player, one finish line over all lanes. */
.road {
  position: relative;
  isolation: isolate;
  padding: 6px 0;
  border-radius: 14px;
  background: #0f1522;
  overflow: hidden;
  /* Never lower than its lanes: without room, the page scrolls. */
  min-height: max-content;
}

.finish {
  position: absolute;
  z-index: 2;
  top: 0;
  bottom: 0;
  right: var(--time-w);
  width: 8px;
  opacity: 0.75;
  background: repeating-conic-gradient(var(--text) 0 25%, transparent 0 50%) 0 0 / 8px 8px;
  transition:
    right 0.7s,
    opacity 0.7s;
}

/* Single races one after the other have no last race: the end of the lanes is no finish line. */
.total:not(.grand-prix) .finish {
  opacity: 0.15;
}

.lanes {
  list-style: none;
  margin: 0;
  padding: 0;
}

.lanes li {
  position: relative;
  height: var(--lane-h);
  background: var(--lane-bg);
  /* To the line of the overall ranking. */
  transform: translateY(calc(var(--shift) * var(--lane-h)));
  transition: transform 0.8s 0.3s cubic-bezier(0.5, 0, 0.2, 1);
}

/* The own line stays on top of the others when the order changes. The finish line is above all of them. */
.lanes li.me {
  z-index: 1;
}

.line {
  position: absolute;
  left: 0;
  right: var(--time-w);
  top: 50%;
  height: 1px;
  background: var(--lane-line);
}

/* The nose stands at the finish line for the winner, further left for the others. */
.car {
  position: absolute;
  z-index: 2;
  top: 0;
  bottom: 0;
  width: var(--glider-w);
  right: calc(
    var(--time-w) + 8px + var(--lane) *
      (100% - var(--time-w) - 8px - var(--name-w) + var(--under-name) - var(--glider-w))
  );
  transition: right 1s 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.trail {
  position: absolute;
  top: calc(50% - 1px);
  height: 2px;
  right: calc(100% - 6px);
  width: var(--trail-w);
  background: linear-gradient(90deg, transparent, var(--c));
  filter: drop-shadow(0 0 4px var(--c));
}

.glider {
  position: absolute;
  left: 0;
  top: calc(50% - var(--glider-w) / 4);
  width: var(--glider-w);
  height: calc(var(--glider-w) / 2);
  filter: drop-shadow(0 0 4px var(--glow));
}

.who {
  position: absolute;
  z-index: 3;
  left: 0;
  top: 0;
  bottom: 0;
  width: var(--name-w);
  padding: 0 14px 0 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  background: linear-gradient(90deg, var(--lane-bg) 78%, transparent);
}

.place {
  flex: none;
  width: 14px;
  font-weight: 700;
}

.name {
  font-weight: 600;
  color: var(--c);
  overflow: hidden;
  text-overflow: ellipsis;
}

.time {
  position: absolute;
  z-index: 3;
  right: 0;
  top: 0;
  bottom: 0;
  width: var(--time-w);
  padding: 0 8px 0 6px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  font-size: 15px;
  font-weight: 600;
  background: var(--lane-bg);
}

.out .place {
  color: var(--muted);
}

/* The points of the race, next to the time. */
.time b {
  min-width: 34px;
  margin-left: 2px;
  text-align: right;
  font-weight: 800;
  color: var(--c);
}

.series .time {
  font-size: 13px;
}

.series .time b {
  font-size: 15px;
}

.moved {
  flex: none;
  width: 9px;
  height: 7px;
  fill: #ff7a6e;
  transform: rotate(180deg);
}

.moved.up {
  fill: var(--good);
  transform: none;
}

.points {
  position: absolute;
  z-index: 3;
  right: 0;
  top: 0;
  bottom: 0;
  width: var(--time-w);
  padding-right: 12px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  font-size: 20px;
  font-weight: 800;
  background: var(--lane-bg);
}

/* In the lane, in front of the finish line: the time column is too narrow for this text. */
.dnf {
  position: absolute;
  z-index: 2;
  top: 0;
  bottom: 0;
  right: calc(var(--time-w) + 14px);
  padding: 0 8px;
  display: flex;
  align-items: center;
  font-size: 12px;
  color: var(--muted);
  background: var(--lane-bg);
}

/* Fastest lap, most presses of the gas and most crashes, below the road. */
.awards {
  grid-area: awards;
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 18px 0 0;
  padding: 12px 10px 0;
  border-top: 1px solid var(--line);
  font-size: 13px;
  transition: opacity 0.4s;
}

/* They belong to the race. Their place stays free, so the lanes do not jump. */
.total .awards {
  opacity: 0;
}

/* The podium takes the place of the lanes and of the awards. */
.stand {
  grid-row: road-start / awards-end;
  grid-column: 1 / -1;
  margin-top: 14px;
}

.awards div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

.awards dt {
  flex: none;
  color: var(--muted);
}

/* Without room, the names end with "…". The value always shows. */
.awards dd {
  display: flex;
  margin: 0;
  min-width: 0;
}

.names {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.who-name {
  font-weight: 600;
}

.value {
  flex: none;
  margin-left: 0.3em;
  font-weight: 700;
}

.value.good {
  color: var(--good);
}

.actions {
  grid-area: actions;
  display: flex;
  flex-direction: column;
  padding-top: 20px;
}

.buttons {
  display: flex;
  gap: 8px;
}

button {
  font: inherit;
  font-size: 15px;
  min-height: 48px;
  color: var(--text);
  background: none;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 11px;
}

button.next {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
}

.next .picture {
  --track-line: 2.2;
  width: 24px;
  height: 24px;
}

button.primary {
  flex: 1;
  font-size: 17px;
  font-weight: 600;
  background: #1b4a6b;
  border-color: #56b4e9;
}

.wait {
  margin: 0;
  text-align: center;
  color: var(--muted);
  white-space: normal;
}

/* Guests: the hint and a quiet way out of the room. */
.guest {
  display: flex;
  align-items: center;
  gap: 12px;
}

.guest .wait {
  flex: 1;
  min-width: 0;
  text-align: left;
  font-size: 14px;
}

.leave {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.leave svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* Very narrow phones (320 px): less space at the sides and for the names, more for the lanes. */
@media (max-width: 359px) {
  .result {
    padding-left: max(12px, env(safe-area-inset-left));
    padding-right: max(12px, env(safe-area-inset-right));
  }

  .race {
    --name-w: 116px;
  }

  .series .race {
    --name-w: 104px;
  }

  .total .race {
    --name-w: 124px;
  }

  /* Four tracks next to each other need some room between them. */
  .tracks > * {
    height: 19px;
    margin-top: 3px;
  }

  .buttons {
    gap: 6px;
  }

  button {
    font-size: 14px;
    padding: 10px 8px;
  }

  button.primary {
    font-size: 15px;
  }
}

/* Low phones held upright (320 × 568): smaller gaps and lanes, so six lanes and the buttons fit. */
@media (orientation: portrait) and (max-height: 619px) {
  .result {
    padding-top: max(56px, calc(env(safe-area-inset-top) + 50px));
    padding-bottom: max(16px, env(safe-area-inset-bottom));
  }

  .head h1 {
    font-size: 26px;
  }

  .race {
    --lane-h: 40px;
    margin-top: 12px;
  }

  .awards {
    gap: 6px;
    margin-top: 12px;
    padding-top: 10px;
  }

  .actions {
    padding-top: 14px;
  }
}

/* Lying across: title at the top, the road below it, at the bottom the lines and the button. */
@media (orientation: landscape) {
  .result {
    max-width: 860px;
    padding: max(18px, env(safe-area-inset-top)) max(32px, env(safe-area-inset-right))
      max(20px, env(safe-area-inset-bottom)) max(32px, env(safe-area-inset-left));
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: 1fr auto auto auto 1fr;
    grid-template-areas: '. .' 'head head' 'road road' 'awards actions' '. .';
    column-gap: 20px;
  }

  .head {
    align-items: center;
    /* Not under the buttons in the top right corner. */
    padding-right: 100px;
  }

  .title {
    flex-direction: row;
    align-items: baseline;
    gap: 12px;
  }

  .head h1 {
    font-size: 26px;
  }

  .race {
    --name-w: 160px;
    --time-w: 92px;
    --lane-h: 33px;
    --glider-w: 32px;
    --trail-w: 120px;
    margin: 10px 0;
  }

  .series .race {
    --name-w: 160px;
    --time-w: 120px;
  }

  .total .race {
    --name-w: 180px;
    --time-w: 70px;
  }

  /* No room for a row more: the tracks show only on higher screens. */
  .total .tracks {
    height: 0;
    opacity: 0;
  }

  .stand {
    grid-row: road;
    margin: 6px 0 12px;
  }

  .awards {
    align-self: center;
    gap: 4px;
    margin: 0;
    padding: 0 0 0 10px;
    border-top: 0;
  }

  .awards div {
    justify-content: flex-start;
    gap: 0.3em;
  }

  .actions {
    align-self: center;
    min-width: 220px;
    padding-top: 0;
  }

  /* Two short lines, so the awards keep their room. */
  .guest .wait {
    max-width: 11em;
  }
}

/* Lying across on a low screen (phone with browser bars): all six lanes and the button stay visible. */
@media (orientation: landscape) and (max-height: 379px) {
  .result {
    padding-top: max(12px, env(safe-area-inset-top));
    padding-bottom: max(12px, env(safe-area-inset-bottom));
  }

  .head h1 {
    font-size: 22px;
  }

  .race {
    --lane-h: 28px;
    --glider-w: 30px;
    margin: 8px 0;
  }

  button {
    min-height: 44px;
    padding: 8px 11px;
  }
}

/* Narrow phones lying across: smaller buttons and gaps, more room for the awards. */
@media (orientation: landscape) and (max-width: 699px) {
  .result {
    padding-left: max(20px, env(safe-area-inset-left));
    padding-right: max(20px, env(safe-area-inset-right));
    column-gap: 12px;
  }

  .awards {
    padding-left: 4px;
    font-size: 12px;
  }

  .buttons {
    gap: 6px;
  }

  button {
    font-size: 14px;
    padding: 8px 8px;
  }

  button.primary {
    font-size: 15px;
  }
}

/* Lying across on a large screen: lanes as high as on a phone held upright. */
@media (orientation: landscape) and (min-height: 560px) {
  .race {
    --lane-h: 44px;
    --glider-w: 36px;
  }

  .total .tracks {
    height: 32px;
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .lanes li,
  .car,
  .finish,
  .tracks,
  .marks {
    transition: none;
  }
}
</style>
