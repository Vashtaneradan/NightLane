<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { LEVEL_LEAD_MS, LEVEL_TOLERANCE_DB, LEVEL_TONE_MS, levelSteps, type LevelDevice, type PlayerInfo } from '@nightlane/shared';
import { sound } from '../audio/engine.ts';
import { analyzeLevels, LevelMic, MicError } from '../audio/level.ts';
import { playerColor } from '../game/colors.ts';
import type { Session } from '../net/session.ts';
import CloseButton from './CloseButton.vue';

/**
 * Volume matching of the devices (KONZEPT.md, section 8.10).
 *
 * The component is always there in the lobby, also when its view is closed:
 * each device must play its tone in a pass. A new pass opens the view on all
 * devices. The device that measures records with its microphone and sends
 * the levels to the server. The server merges the passes and sends each
 * device what it must do.
 */
const props = defineProps<{ session: Session }>();
const open = defineModel<boolean>('open', { required: true });

const st = props.session.state;
const level = computed(() => st.lobby?.level ?? null);
const players = computed<PlayerInfo[]>(() => st.lobby?.players ?? []);
const me = computed(() => players.value.find((p) => p.id === st.you) ?? null);
const player = (id: string): PlayerInfo | null => players.value.find((p) => p.id === id) ?? null;
const nameOf = (id: string): string => player(id)?.name ?? '?';
const colorOf = (id: string): string => {
  const p = player(id);
  return p ? playerColor(p.color) : 'var(--muted)';
};
const numberOf = (id: string): string => {
  const pos = player(id)?.position;
  return pos === null || pos === undefined ? '' : String(pos + 1);
};

const measuring = computed(() => level.value?.status === 'measuring');
/** This device measures the pass that runs now. */
const iMeasure = computed(() => measuring.value && level.value?.mic === st.you);
const devices = computed<LevelDevice[]>(() => level.value?.devices ?? []);
const mine = computed<LevelDevice | null>(() => devices.value.find((d) => d.player === st.you) ?? null);
const mics = computed(() => level.value?.mics ?? []);
const hasResult = computed(() => !measuring.value && mics.value.length > 0);
/** Other devices that the round has not measured yet: the microphones, and devices that came later. */
const missing = computed(() => devices.value.filter((d) => d.advice === 'missing' && d.player !== st.you));
/** This device can fill them in, if it has not measured in this round. */
const canAdd = computed(() => hasResult.value && missing.value.length > 0 && !mics.value.includes(st.you ?? ''));

// A clock for the view while a pass runs: who plays now, the meter.
const now = ref(performance.now());
let frame = 0;
function tick(): void {
  now.value = performance.now();
  frame = requestAnimationFrame(tick);
}
watch(
  measuring,
  (on) => {
    cancelAnimationFrame(frame);
    if (on) tick();
  },
  { immediate: true },
);
const serverNow = computed(() => props.session.clock.serverTime(now.value));
const playingNow = computed(() => {
  const l = level.value;
  if (!l || !measuring.value) return null;
  return l.slots.find((s) => serverNow.value >= s.at && serverNow.value < s.at + LEVEL_TONE_MS)?.player ?? null;
});
const mySlot = computed(() => (measuring.value ? (level.value?.slots.find((s) => s.player === st.you) ?? null) : null));
/** State of a device in the pass: waits, plays, played. */
function slotState(id: string): 'wait' | 'play' | 'done' | 'mic' {
  const l = level.value;
  if (!l) return 'wait';
  if (l.mic === id) return 'mic';
  const slot = l.slots.find((s) => s.player === id);
  if (!slot) return 'wait';
  if (serverNow.value >= slot.at + LEVEL_TONE_MS) return 'done';
  return serverNow.value >= slot.at ? 'play' : 'wait';
}

// Sound of this device: the tone plays only when the sound is on and unlocked.
const soundState = shallowRef({ unlocked: sound.unlocked, enabled: sound.settings.enabled });
const stopSound = sound.subscribe(() => {
  soundState.value = { unlocked: sound.unlocked, enabled: sound.settings.enabled };
  scheduleTone();
});

// --------------------------------------------------------------- the tone

/** Pass whose tone this device has scheduled. */
let tonePass = 0;
let stopTone: (() => void) | null = null;
/** A pass that started before the view was there does not open it. */
let seenPass = level.value?.status === 'measuring' ? 0 : (level.value?.pass ?? 0);

function scheduleTone(): void {
  const l = level.value;
  const slot = mySlot.value;
  if (!l || !slot || tonePass === l.pass) return;
  const delay = props.session.localTime(slot.at) - performance.now();
  // Too late: the microphone would only hear a part of it.
  if (delay < -150) return;
  const stop = sound.levelTone(delay);
  if (!stop) return;
  tonePass = l.pass;
  stopTone = stop;
}

watch(
  () => [level.value?.pass, level.value?.status] as const,
  ([pass, status]) => {
    if (pass === undefined) return;
    if (status === 'measuring') {
      if (pass > seenPass) {
        seenPass = pass;
        open.value = true;
      }
      scheduleTone();
    } else if (stopTone) {
      stopTone();
      stopTone = null;
    }
  },
  { immediate: true },
);

// --------------------------------------------------------- the microphone

const mic = shallowRef<LevelMic | null>(null);
const starting = ref(false);
const micError = ref('');
/** Number of the last pass when this device asked to measure. */
let askedAfter = 0;
/** Pass that this device measures, 0 when none. */
let micPass = 0;
let startTimer: ReturnType<typeof setTimeout> | null = null;
let finishTimer: ReturnType<typeof setTimeout> | null = null;
/** The lobby is gone (race): a microphone that comes later stops at once. */
let unmounted = false;

/** Measure with this device. add: fill in the round, else a new round. */
async function measure(add: boolean): Promise<void> {
  if (starting.value || iMeasure.value) return;
  micError.value = '';
  stopMic();
  const m = new LevelMic();
  starting.value = true;
  try {
    await m.start();
  } catch (e) {
    m.stop();
    starting.value = false;
    micError.value = e instanceof MicError ? e.message : 'Das Mikrofon ging nicht an.';
    return;
  }
  if (unmounted) {
    m.stop();
    return;
  }
  mic.value = m;
  askedAfter = level.value?.pass ?? 0;
  props.session.send({ t: 'levelStart', add });
  startTimer = setTimeout(() => {
    if (micPass) return;
    stopMic();
    micError.value = 'Die Messung hat nicht begonnen. Versuche es noch einmal.';
  }, 4000);
}

watch(level, (l) => {
  if (!l) return;
  if (mic.value && !micPass && l.status === 'measuring' && l.mic === st.you && l.pass > askedAfter) {
    micPass = l.pass;
    starting.value = false;
    if (startTimer) clearTimeout(startTimer);
    startTimer = null;
    const last = l.slots[l.slots.length - 1];
    const end = props.session.localTime((last?.at ?? 0) + LEVEL_TONE_MS) + 300;
    finishTimer = setTimeout(finish, Math.max(0, end - performance.now()));
  } else if (micPass && (l.pass !== micPass || l.status !== 'measuring')) {
    // The pass ended without this device (another device, the race, a timeout).
    stopMic();
  }
});

/** After the last tone: levels of all tones, to the server. */
function finish(): void {
  const l = level.value;
  const m = mic.value;
  const first = l?.slots[0];
  if (!l || !m || !first || l.pass !== micPass || l.status !== 'measuring') {
    stopMic();
    return;
  }
  const local = (t: number): number => props.session.localTime(t);
  // A margin at each end: the clocks, the delay of the speakers and the microphone, the fade of the tone.
  const result = analyzeLevels(
    m.samples,
    { start: local(first.at - LEVEL_LEAD_MS) + 300, end: local(first.at) - 150 },
    l.slots.map((s) => ({ player: s.player, start: local(s.at) + 250, end: local(s.at + LEVEL_TONE_MS) - 150 })),
  );
  props.session.send({ t: 'levelResult', pass: micPass, ...result });
  stopMic();
}

function cancel(): void {
  if (micPass) props.session.send({ t: 'levelCancel', pass: micPass, reason: `${me.value?.name ?? 'Das Gerät'} hat abgebrochen.` });
  stopMic();
}

/** The X. On the device that measures, it also stops the pass. */
function close(): void {
  if (iMeasure.value) cancel();
  open.value = false;
}

function stopMic(): void {
  if (startTimer) clearTimeout(startTimer);
  if (finishTimer) clearTimeout(finishTimer);
  startTimer = null;
  finishTimer = null;
  mic.value?.stop();
  mic.value = null;
  micPass = 0;
  starting.value = false;
}

/** Level of the microphone for the meter, 0 to 1 over 60 dB. */
const meter = computed(() => {
  void now.value;
  const db = mic.value?.last ?? -Infinity;
  return Math.min(1, Math.max(0, (db + 80) / 60));
});

onBeforeUnmount(() => {
  unmounted = true;
  if (micPass) cancel();
  stopMic();
  stopTone?.();
  stopSound();
  cancelAnimationFrame(frame);
});

// ---------------------------------------------------------------- result

/** Range of the bars around the target, in dB. */
const RANGE_DB = 15;
/** Place of a device on the bar, 0 to 100 %: the target is in the middle, louder to the right. */
function barPos(d: LevelDevice): number {
  return 50 + (Math.max(-RANGE_DB, Math.min(RANGE_DB, -d.change)) / RANGE_DB) * 50;
}
const okZone = `${50 - (LEVEL_TOLERANCE_DB / RANGE_DB) * 50}%`;
const okWidth = `${(LEVEL_TOLERANCE_DB / RANGE_DB) * 100}%`;

function shortText(d: LevelDevice): string {
  switch (d.advice) {
    case 'up':
      return `lauter, ${levelSteps(d.change)}×`;
    case 'down':
      return `leiser, ${levelSteps(d.change)}×`;
    case 'ok':
      return d.max ? 'passt (voll)' : 'passt';
    case 'unheard':
      return 'nicht gehört';
    case 'missing':
      return mics.value.includes(d.player) ? 'hat gemessen' : 'nicht gemessen';
  }
}
/** A number in German: decimal comma, a real minus sign. */
function num(v: number, plus = false): string {
  const text = Math.abs(v)
    .toFixed(v % 1 === 0 ? 0 : 1)
    .replace('.', ',');
  return `${v < 0 ? '−' : plus && v > 0 ? '+' : ''}${text}`;
}
const dbText = (v: number): string => `${num(v, true)} dB`;

function setMax(on: boolean): void {
  props.session.send({ t: 'levelMax', on });
}
</script>

<template>
  <div v-if="open" class="level-back" @click.self="open = false">
    <div class="level-sheet">
      <div class="head">
        <span class="title">Lautstärke angleichen</span>
        <CloseButton :label="iMeasure ? 'Messung abbrechen' : 'Schließen'" @click="close" />
      </div>

      <!-- A pass runs. -->
      <template v-if="measuring && level">
        <template v-if="iMeasure">
          <p class="lead">Halte dieses Gerät ruhig, etwa 40 cm über der Mitte der Geräte. Bitte leise sein.</p>
          <div class="meter" aria-hidden="true"><div class="meter-bar" :style="{ width: meter * 100 + '%' }" /></div>
        </template>
        <template v-else>
          <p class="lead">{{ nameOf(level.mic) }} misst. Bitte leise sein.</p>
          <p v-if="mySlot" class="own" :class="slotState(st.you ?? '')">
            <template v-if="slotState(st.you ?? '') === 'play'">♪ Dieses Gerät spielt jetzt.</template>
            <template v-else-if="slotState(st.you ?? '') === 'done'">✓ Dieses Gerät hat gespielt.</template>
            <template v-else>Gleich spielt dieses Gerät einen kurzen Ton.</template>
          </p>
          <p v-if="mySlot && !soundState.enabled" class="warn">Der Ton ist aus. Schalte ihn mit dem Lautsprecher-Symbol in der Lobby an und miss neu.</p>
          <p v-else-if="mySlot && !soundState.unlocked" class="warn">Tippe einmal auf den Bildschirm, damit dieses Gerät seinen Ton spielen kann.</p>
        </template>
        <ul class="devices">
          <li v-for="s in level.slots" :key="s.player" :class="slotState(s.player)">
            <span class="num" :style="{ color: colorOf(s.player) }">{{ numberOf(s.player) }}</span>
            <span class="who" :style="{ color: colorOf(s.player) }">{{ nameOf(s.player) }}</span>
            <span class="state">{{ slotState(s.player) === 'play' ? '♪ spielt' : slotState(s.player) === 'done' ? '✓' : '' }}</span>
          </li>
        </ul>
      </template>

      <!-- Result of the round. -->
      <template v-else-if="hasResult && level">
        <div v-if="mine" class="advice" :class="mine.advice">
          <template v-if="mine.advice === 'up'">
            <span class="sign">▲</span>
            <div>
              <strong>Lauter stellen</strong>
              <span>Etwa {{ levelSteps(mine.change) }}× die Taste „lauter“ drücken ({{ dbText(mine.change) }}).</span>
            </div>
          </template>
          <template v-else-if="mine.advice === 'down'">
            <span class="sign">▼</span>
            <div>
              <strong>Leiser stellen</strong>
              <span>Etwa {{ levelSteps(mine.change) }}× die Taste „leiser“ drücken ({{ dbText(mine.change) }}).</span>
            </div>
          </template>
          <template v-else-if="mine.advice === 'ok'">
            <span class="sign">✓</span>
            <div>
              <strong>Passt</strong>
              <span v-if="mine.max">Dieses Gerät ist auf voll gestellt. Die anderen richten sich danach.</span>
              <span v-else>Die Lautstärke dieses Geräts passt zu den anderen.</span>
            </div>
          </template>
          <template v-else-if="mine.advice === 'unheard'">
            <span class="sign">?</span>
            <div>
              <strong>Nicht gehört</strong>
              <span>Ist der Ton an und die Lautstärke nicht auf null? Am iPhone den Stummschalter ausschalten. Dann neu messen.</span>
            </div>
          </template>
          <template v-else-if="mics.includes(mine.player)">
            <span class="sign">🎤</span>
            <div>
              <strong>Dieses Gerät hat gemessen</strong>
              <span>Damit es selbst gemessen wird: leg es an seinen Platz, halte ein anderes Gerät über die Mitte und tippe dort auf „Mit diesem Gerät ergänzen“.</span>
            </div>
          </template>
          <template v-else>
            <span class="sign">·</span>
            <div>
              <strong>Nicht gemessen</strong>
              <span>Dieses Gerät kam nach der Messung dazu. Bitte neu messen.</span>
            </div>
          </template>
        </div>
        <div v-if="mine && (mine.advice === 'up' || mine.max)" class="max">
          <button v-if="!mine.max" class="small" @click="setMax(true)">Geht nicht lauter</button>
          <button v-else class="small" @click="setMax(false)">Doch nicht auf voll</button>
        </div>

        <ul class="devices result">
          <li v-for="d in devices" :key="d.player" :class="{ me: d.player === st.you }">
            <span class="num" :style="{ color: colorOf(d.player) }">{{ numberOf(d.player) }}</span>
            <span class="who" :style="{ color: colorOf(d.player) }">{{ nameOf(d.player) }}</span>
            <span class="bar">
              <span class="zone" :style="{ left: okZone, width: okWidth }" />
              <span class="mid" />
              <span v-if="d.db !== null" class="dot" :style="{ left: barPos(d) + '%', background: colorOf(d.player) }" />
            </span>
            <span class="state" :class="d.advice">{{ shortText(d) }}</span>
          </li>
        </ul>
        <p class="muted legend">Mitte: Ziel. Links zu leise, rechts zu laut.</p>
        <p v-if="!level.exact" class="muted">Mit zwei Geräten vergleicht die Messung zwei Mikrofone. Das ist ungenauer.</p>
        <p v-if="level.status === 'failed'" class="warn">{{ level.reason }}</p>
        <p v-if="micError" class="warn">{{ micError }}</p>

        <div class="actions">
          <button v-if="canAdd" class="primary" data-sound="" :disabled="starting" @click="measure(true)">Mit diesem Gerät ergänzen</button>
          <button :class="canAdd ? 'small' : 'primary'" data-sound="" :disabled="starting" @click="measure(false)">Neu messen</button>
        </div>
        <p v-if="canAdd" class="muted">Ergänzen misst {{ missing.map((d) => nameOf(d.player)).join(', ') }}. Halte dazu dieses Gerät über die Mitte.</p>
        <p class="muted small-print">
          Nach dem Einstellen: neu messen.
          <template v-if="level.target !== null"> Ziel {{ num(level.target) }} dB, Raum {{ num(level.noise ?? 0) }} dB am Mikrofon.</template>
        </p>
      </template>

      <!-- Before the first result. -->
      <template v-else>
        <p class="lead">Alle Geräte spielen nacheinander einen kurzen Ton. Ein Gerät hört mit dem Mikrofon zu und zeigt dann jedem Gerät, ob es lauter oder leiser gestellt werden muss.</p>
        <ol class="guide">
          <li>Alle Geräte liegen an ihrem Platz, der Ton ist an.</li>
          <li>Nimm dieses Gerät in die Hand und halte es etwa 40 cm über die Mitte der anderen Geräte, Bildschirm nach oben.</li>
          <li>Tippe auf „Messen“ und erlaube das Mikrofon. Bitte leise sein.</li>
        </ol>
        <p v-if="level?.status === 'failed'" class="warn">{{ level.reason }}</p>
        <p v-if="micError" class="warn">{{ micError }}</p>
        <div class="actions">
          <button class="primary" data-sound="" :disabled="starting" @click="measure(false)">{{ starting ? 'Mikrofon …' : 'Messen' }}</button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.level-back {
  position: absolute;
  inset: 0;
  z-index: 25;
  display: flex;
  align-items: flex-end;
  background: rgba(5, 8, 15, 0.45);
}
.level-sheet {
  width: 100%;
  max-width: 520px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: calc(100% - max(16px, env(safe-area-inset-top)));
  overflow-y: auto;
  padding: 14px 16px max(20px, calc(env(safe-area-inset-bottom) + 12px));
  background: var(--panel);
  border-top: 1px solid var(--line);
  border-radius: 16px 16px 0 0;
  backdrop-filter: blur(6px);
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.title {
  color: var(--muted);
  font-size: 13px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}
p {
  margin: 0;
}
.lead {
  font-size: 15px;
}
.muted {
  color: var(--muted);
  font-size: 13px;
}
.small-print {
  font-size: 12px;
}
.warn {
  color: #f0a020;
  font-size: 13px;
}
.guide {
  margin: 0;
  padding-left: 18px;
  font-size: 13px;
  color: var(--muted);
}
.guide li + li {
  margin-top: 2px;
}
.own {
  font-size: 17px;
  font-weight: 700;
}
.own.play {
  color: var(--good);
}
.meter {
  height: 10px;
  border-radius: 5px;
  background: #0c1220;
  border: 1px solid var(--line);
  overflow: hidden;
}
.meter-bar {
  height: 100%;
  background: linear-gradient(to right, #2ed3a0, #f0e442 70%, #ff6b3d);
  transition: width 60ms linear;
}
.devices {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.devices li {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  padding: 3px 6px;
  border-radius: 8px;
}
.devices.result li {
  grid-template-columns: 18px minmax(0, 7em) minmax(60px, 1fr) 7.5em;
}
.devices li.play {
  background: rgba(74, 222, 128, 0.15);
}
.devices li.me {
  background: rgba(232, 238, 252, 0.06);
}
.num {
  font-weight: 800;
  text-align: center;
}
.who {
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.state {
  font-size: 13px;
  color: var(--muted);
  text-align: right;
  white-space: nowrap;
}
.state.up,
.state.down {
  color: #f0a020;
}
.state.ok {
  color: var(--good);
}
.state.unheard {
  color: #ff6b3d;
}
.bar {
  position: relative;
  height: 14px;
  border-radius: 7px;
  background: #0c1220;
  border: 1px solid var(--line);
}
.zone {
  position: absolute;
  top: 0;
  bottom: 0;
  background: rgba(74, 222, 128, 0.25);
}
.mid {
  position: absolute;
  top: -3px;
  bottom: -3px;
  left: 50%;
  width: 2px;
  margin-left: -1px;
  background: var(--text);
}
.dot {
  position: absolute;
  top: 50%;
  width: 12px;
  height: 12px;
  margin: -6px 0 0 -6px;
  border-radius: 50%;
  border: 2px solid #05080f;
}
.advice {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: #0c1220;
}
.advice div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 13px;
  color: var(--muted);
}
.advice strong {
  font-size: 19px;
  color: var(--text);
}
.sign {
  font-size: 34px;
  font-weight: 800;
  line-height: 1;
  min-width: 1.1em;
  text-align: center;
}
.advice.up .sign,
.advice.down .sign {
  color: #f0a020;
}
.advice.ok .sign {
  color: var(--good);
}
.advice.unheard .sign {
  color: #ff6b3d;
}
.max {
  display: flex;
  justify-content: flex-end;
}
.legend {
  font-size: 12px;
}
.actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.actions .primary {
  flex: 1;
}
button {
  font: inherit;
  color: var(--text);
  background: #16203a;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 14px;
}
button.primary {
  font-size: 17px;
  background: #1b4a6b;
  border-color: #56b4e9;
}
button.small {
  font-size: 13px;
  padding: 6px 10px;
  white-space: nowrap;
}
button:disabled {
  opacity: 0.45;
}
</style>
