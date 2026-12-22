<script setup lang="ts">
import { computed } from 'vue';
import { playerColor, playerColorAlpha, playerColorOn } from '../game/colors.ts';
import { buildResult, type ResultLine } from '../game/result.ts';
import type { Session } from '../net/session.ts';
import GliderIcon from './GliderIcon.vue';
import { trackShot } from './trackShot.ts';

/**
 * Result after the race as a photo finish (KONZEPT.md, section 5, step 7):
 * each player has a lane, the glider stands as far in front of the finish
 * line as it was behind the winner. Right of the line the time of the winner
 * and the time behind the winner for the others. Times never wrap. Behind
 * all of it, the track of this device from the end of the race, very dim.
 */
const props = defineProps<{ session: Session }>();
const emit = defineEmits<{ leave: [] }>();
const st = props.session.state;

/** Background of the road. The lanes and the names use it too. */
const ROAD = '#0f1522';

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

/** Glider of the player. Without a choice, the server uses the color index. */
function vehicleOf(line: ResultLine): number {
  return st.lobby?.players.find((p) => p.id === line.player)?.vehicle ?? line.color;
}

function laneStyle(line: ResultLine): Record<string, string | number> {
  return {
    '--c': playerColor(line.color),
    '--glow': playerColorAlpha(line.color, 0.6),
    '--lane': line.lane ?? 0,
    '--lane-line': playerColorAlpha(line.color, line.me ? 0.5 : 0.3),
    '--lane-bg': line.me ? playerColorOn(line.color, 0.12, ROAD) : ROAD,
  };
}
</script>

<template>
  <main class="result">
    <div v-if="trackShot" class="backdrop" :style="{ backgroundImage: `url(${trackShot})` }" aria-hidden="true" />
    <header class="head">
      <h1>Zieleinlauf</h1>
      <div class="label">{{ st.lobby?.laps }} Runden</div>
    </header>

    <div class="road">
      <div class="finish" aria-hidden="true" />
      <ol class="lanes">
        <li v-for="r in board.lines" :key="r.player" :class="{ out: !r.finished }" :style="laneStyle(r)">
          <span class="line" aria-hidden="true" />
          <span v-if="r.finished" class="car" aria-hidden="true">
            <span class="trail" />
            <GliderIcon class="glider" :vehicle="vehicleOf(r)" :color="playerColor(r.color)" />
          </span>
          <span v-else class="dnf">nicht im Ziel</span>
          <span class="who">
            <span class="place">{{ r.finished ? r.place : '–' }}</span>
            <span class="name">{{ r.name }}</span>
          </span>
          <span v-if="r.finished" class="time">{{ r.time }}</span>
        </li>
      </ol>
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

    <div class="actions">
      <div v-if="!isHost" class="guest">
        <p class="wait">{{ plan?.ok ? 'Der Host startet das nächste Rennen.' : 'Der Host geht zurück zur Lobby.' }}</p>
        <button class="leave" @click="leave">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" /></svg>
          Verlassen
        </button>
      </div>
      <div v-else-if="plan?.ok" class="buttons">
        <button class="primary" @click="again(false)">Revanche</button>
        <button v-if="plan.variants > 1" @click="again(true)">Nächste Strecke</button>
        <button @click="session.send({ t: 'lobby' })">Lobby</button>
      </div>
      <button v-else class="primary" @click="session.send({ t: 'lobby' })">Zurück zur Lobby</button>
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
  flex-direction: column-reverse;
  gap: 2px;
  padding: 0 10px;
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

/* The road: one lane for each player, one finish line over all lanes. */
.road {
  --name-w: 128px;
  --time-w: 80px;
  --lane-h: 44px;
  --glider-w: 36px;
  --trail-w: 90px;
  /* The glider can go this far under the fading end of the name. */
  --under-name: 24px;
  grid-area: road;
  position: relative;
  isolation: isolate;
  margin-top: 18px;
  padding: 6px 0;
  border-radius: 14px;
  background: #0f1522;
  overflow: hidden;
  /* Never lower than its lanes: without room, the page scrolls. */
  min-height: max-content;
}

.finish {
  position: absolute;
  z-index: 1;
  top: 0;
  bottom: 0;
  right: var(--time-w);
  width: 8px;
  opacity: 0.75;
  background: repeating-conic-gradient(var(--text) 0 25%, transparent 0 50%) 0 0 / 8px 8px;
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

  .road {
    --name-w: 116px;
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

  .road {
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
    flex-direction: row;
    align-items: baseline;
    gap: 12px;
    /* Not under the buttons in the top right corner. */
    padding-right: 90px;
  }

  .head h1 {
    font-size: 26px;
  }

  .road {
    --name-w: 160px;
    --time-w: 92px;
    --lane-h: 33px;
    --glider-w: 32px;
    --trail-w: 120px;
    margin: 10px 0;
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

  .road {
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
  .road {
    --lane-h: 44px;
    --glider-w: 36px;
  }
}
</style>
