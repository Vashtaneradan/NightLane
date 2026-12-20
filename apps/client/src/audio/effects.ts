/**
 * Short sounds of the race and the menus (KONZEPT.md, section 8.6), made live
 * with the Web Audio API. Each function schedules its nodes from time `at`
 * and lets them end by themselves.
 */

/** Names of all short sounds. The race logic uses only these names, so it does not need Web Audio. */
export const EFFECT_NAMES = [
  'crash',
  'collision',
  'respawn',
  'crossing',
  'slipBeep',
  'countdown',
  'go',
  'lap',
  'bestLap',
  'finalLap',
  'finish',
  'win',
  'raceEnd',
  'click',
  'select',
  'confirm',
  'back',
] as const;

export type EffectName = (typeof EFFECT_NAMES)[number];

export interface EffectOptions {
  /** Strength, 0 to 1. For crash and crossing: the speed. For slipBeep: how far over the warning level. */
  level?: number;
  /** For crash: the collision sound plays at the same time, so the flight before the impact is quieter. */
  afterCollision?: boolean;
  /** Volume of this sound on this device, 0 to 1 (default 1): lower when the glider is at the edge of the screen. */
  gain?: number;
}

/** Level of the flight before the impact when a collision sound plays at the same time. */
export const FLIGHT_AFTER_COLLISION = 0.25;

/** Gain of the collision sound. */
const COLLISION_GAIN = 1.4;

/** Bus of each sound: race effects or menu clicks. */
export const EFFECT_BUS: Record<EffectName, 'fx' | 'ui'> = {
  crash: 'fx',
  collision: 'fx',
  respawn: 'fx',
  crossing: 'fx',
  slipBeep: 'fx',
  countdown: 'fx',
  go: 'fx',
  lap: 'fx',
  bestLap: 'fx',
  finalLap: 'fx',
  finish: 'fx',
  win: 'fx',
  raceEnd: 'fx',
  click: 'ui',
  select: 'ui',
  confirm: 'ui',
  back: 'ui',
};

/** Time from the crash to the impact, in s. The sparks show at the same time (presenter.ts, SPARK_TIME). */
export const IMPACT_DELAY = 0.33;

export interface FxTarget {
  ctx: BaseAudioContext;
  out: AudioNode;
  noise: AudioBuffer;
}

type Effect = (t: FxTarget, at: number, level: number, options: EffectOptions) => void;
const EFFECTS: Record<EffectName, Effect> = {
  crash: (t, at, level, o) => crash(t, at, level, o.afterCollision ? FLIGHT_AFTER_COLLISION : 1),
  collision,
  respawn,
  crossing,
  slipBeep,
  countdown: (t, at) => {
    tone(t, at, 'triangle', 659.25, { peak: 0.5, hold: 0.12, decay: 0.08 });
    tone(t, at, 'sine', 1318.5, { peak: 0.15, hold: 0.1, decay: 0.06 });
  },
  go,
  lap: (t, at) => {
    bell(t, at, 783.99, 0.5, 0.45);
    bell(t, at + 0.09, 1174.66, 0.7, 0.45);
  },
  bestLap: (t, at) => {
    [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => bell(t, at + i * 0.07, f, i === 3 ? 1 : 0.45, 0.42));
  },
  finalLap: (t, at) => {
    bell(t, at, 1318.5, 0.25, 0.45);
    bell(t, at + 0.11, 1318.5, 0.25, 0.45);
    bell(t, at + 0.22, 1760, 0.9, 0.5);
  },
  finish: (t, at) => {
    [1046.5, 1318.5, 1567.98, 2093].forEach((f, i) => bell(t, at + i * 0.06, f, 0.6, 0.38));
    pad(t, at + 0.2, [523.25, 659.25, 783.99], 1.3, 0.16);
  },
  win: (t, at) => {
    [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98, 2093].forEach((f, i) => bell(t, at + i * 0.055, f, 0.5, 0.36));
    pad(t, at + 0.35, [261.63, 523.25, 659.25, 783.99, 1046.5], 2, 0.2);
    for (let i = 0; i < 10; i++) bell(t, at + 0.5 + Math.random() * 1.1, 2093 * (1 + Math.floor(Math.random() * 4) / 4), 0.3, 0.12);
  },
  raceEnd,
  click: (t, at) => {
    tone(t, at, 'sine', 1500, { to: 900, peak: 0.35, attack: 0.002, decay: 0.045 });
    noiseHit(t, at, { type: 'highpass', freq: 3000, peak: 0.08, decay: 0.012 });
  },
  select: (t, at) => {
    tone(t, at, 'triangle', 880, { peak: 0.3, decay: 0.06 });
    tone(t, at + 0.06, 'triangle', 1320, { peak: 0.3, decay: 0.09 });
  },
  confirm: (t, at) => {
    [660, 990, 1320].forEach((f, i) => tone(t, at + i * 0.055, 'triangle', f, { peak: 0.3, decay: i === 2 ? 0.2 : 0.07 }));
  },
  back: (t, at) => {
    tone(t, at, 'triangle', 990, { peak: 0.28, decay: 0.06 });
    tone(t, at + 0.06, 'triangle', 660, { peak: 0.28, decay: 0.11 });
  },
};

export function playEffect(target: FxTarget, name: EffectName, options: EffectOptions = {}, at = target.ctx.currentTime): void {
  const level = Math.min(1, Math.max(0, options.level ?? 1));
  EFFECTS[name](target, at, level, options);
}

// ------------------------------------------------------------------- effects

/**
 * Crash (KONZEPT.md, sections 8.3 and 8.6), "Energie-Kollaps": the hover field
 * fails with a falling "pwoow", after IMPACT_DELAY a deep boom, then the
 * electronics die with a low buzz. flight is the level of the sound before
 * the impact, 0 to 1.
 */
function crash(t: FxTarget, at: number, level: number, flight: number): void {
  const strength = 0.55 + 0.45 * level;
  const hit = at + IMPACT_DELAY;
  // The field fails: two detuned saw waves fall through a resonant low-pass filter.
  const lp = filter(t, 'lowpass', 2400, 7);
  lp.frequency.setValueAtTime(2400, at);
  lp.frequency.exponentialRampToValueAtTime(160, hit + 0.25);
  lp.connect(envelope(t, at, 0.22 * strength * flight, 0.01, IMPACT_DELAY - 0.05, 0.35)).connect(t.out);
  for (const detune of [-14, 14]) {
    const osc = t.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(240, at);
    osc.frequency.exponentialRampToValueAtTime(38, hit + 0.3);
    osc.connect(lp);
    osc.start(at);
    osc.stop(hit + 0.4);
  }
  // Impact: a deep boom with a low rumble.
  tone(t, hit, 'sine', 75, { to: 26, peak: 0.55 * strength, attack: 0.004, decay: 0.6, out: saturate(t) });
  noiseHit(t, hit, { type: 'lowpass', freq: 900, freqTo: 70, peak: 0.45 * strength, attack: 0.004, decay: 0.55 });
  // The electronics die: low buzz bursts, each shorter and weaker.
  const buzz = filter(t, 'lowpass', 700, 1);
  for (const [dt, length, k] of [
    [0.12, 0.09, 1],
    [0.27, 0.06, 0.6],
    [0.38, 0.035, 0.35],
  ] as const) {
    tone(t, hit + dt, 'square', 58, { peak: 0.16 * k * strength, attack: 0.004, hold: length, decay: 0.03, out: buzz });
    tone(t, hit + dt, 'sawtooth', 117, { peak: 0.08 * k * strength, attack: 0.004, hold: length, decay: 0.03, out: buzz });
  }
}

/**
 * Two gliders touch in a lane crossing (KONZEPT.md, section 8.3), "Stromschlag":
 * the hover fields short out with a low, chopped "brzzt". The crash sound
 * comes at the same time.
 */
function collision(target: FxTarget, at: number, level: number): void {
  // Louder than alone, so the collision stands out from the crash that follows.
  const out = target.ctx.createGain();
  out.gain.value = COLLISION_GAIN;
  out.connect(target.out);
  const t: FxTarget = { ...target, out };
  const strength = 0.6 + 0.4 * level;
  const end = at + 0.2;
  const bp = filter(t, 'bandpass', 900, 1.5);
  const gate = t.ctx.createGain();
  gate.gain.value = 0.5;
  const chop = t.ctx.createOscillator();
  chop.type = 'square';
  chop.frequency.value = 32;
  const chopDepth = t.ctx.createGain();
  chopDepth.gain.value = 0.5;
  chop.connect(chopDepth).connect(gate.gain);
  bp.connect(gate).connect(envelope(t, at, 0.65 * strength, 0.003, 0.1, 0.08)).connect(t.out);
  for (const [type, f] of [
    ['sawtooth', 70],
    ['square', 141],
  ] as const) {
    const osc = t.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f, at);
    osc.frequency.exponentialRampToValueAtTime(f * 0.78, end);
    osc.connect(bp);
    osc.start(at);
    osc.stop(end + 0.02);
  }
  chop.start(at);
  chop.stop(end + 0.02);
  noiseHit(t, at, { type: 'lowpass', freq: 2500, peak: 0.25 * strength, attack: 0.001, decay: 0.015 });
}

/** The glider is back on its lane: a short rising "reboot". */
function respawn(t: FxTarget, at: number): void {
  tone(t, at, 'sine', 440, { to: 880, peak: 0.25, attack: 0.01, decay: 0.09 });
  tone(t, at + 0.1, 'sine', 660, { to: 1320, peak: 0.25, attack: 0.01, decay: 0.12 });
  tone(t, at + 0.1, 'triangle', 1980, { peak: 0.06, attack: 0.02, decay: 0.2 });
}

/** Drive through a lane crossing (KONZEPT.md, section 7.5): a whoosh with a light zap. */
function crossing(t: FxTarget, at: number, level: number): void {
  const strength = 0.4 + 0.6 * level;
  const src = noiseSource(t, at, 0.5);
  const bp = filter(t, 'bandpass', 500, 1.8);
  bp.frequency.setValueAtTime(500, at);
  bp.frequency.exponentialRampToValueAtTime(3200, at + 0.18);
  bp.frequency.exponentialRampToValueAtTime(700, at + 0.42);
  const g = t.ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.8 * strength, at + 0.15);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
  src.connect(bp).connect(g).connect(t.out);
  tone(t, at + 0.08, 'sine', 1567.98, { to: 1046.5, peak: 0.2 * strength, attack: 0.01, decay: 0.22 });
  tone(t, at + 0.08, 'sine', 2349.3, { to: 1567.98, peak: 0.08 * strength, attack: 0.01, decay: 0.18 });
}

/** One warning beep while the slip meter is high. */
function slipBeep(t: FxTarget, at: number, level: number): void {
  tone(t, at, 'square', 1760, { peak: 0.14 + 0.1 * level, attack: 0.003, hold: 0.035, decay: 0.03, out: filter(t, 'lowpass', 4000, 0.7) });
}

/** Start: a higher, longer tone after the three lamp beeps. */
function go(t: FxTarget, at: number): void {
  const lp = filter(t, 'lowpass', 4000, 0.7);
  tone(t, at, 'square', 1318.5, { peak: 0.3, attack: 0.005, hold: 0.32, decay: 0.25, out: lp });
  tone(t, at, 'sine', 2637, { peak: 0.1, attack: 0.005, hold: 0.3, decay: 0.2 });
  tone(t, at, 'sine', 110, { to: 55, peak: 0.5, attack: 0.005, decay: 0.4 });
  noiseHit(t, at, { type: 'highpass', freq: 1500, freqTo: 6000, peak: 0.12, attack: 0.05, decay: 0.35 });
}

/** FINISH over all screens: a rising swell, then a deep chord with a bright bell. */
function raceEnd(t: FxTarget, at: number): void {
  const swell = 0.35;
  const src = noiseSource(t, at, swell + 0.05);
  const hp = filter(t, 'highpass', 2500, 0.7);
  const g = t.ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.35, at + swell);
  g.gain.linearRampToValueAtTime(0, at + swell + 0.02);
  src.connect(hp).connect(g).connect(t.out);
  const hit = at + swell;
  pad(t, hit, [110, 164.81, 220, 277.18, 329.63], 1.8, 0.22, 2400);
  tone(t, hit, 'sine', 90, { to: 40, peak: 0.45, attack: 0.004, decay: 0.5 });
  bell(t, hit, 1760, 1.2, 0.3);
  bell(t, hit + 0.12, 2637, 1, 0.2);
}

// ------------------------------------------------------------------- helpers

interface ToneOptions {
  to?: number;
  peak: number;
  attack?: number;
  hold?: number;
  decay: number;
  out?: AudioNode;
}

/** An oscillator with an exponential envelope. With `to`, the pitch slides there during the decay. */
function tone(t: FxTarget, at: number, type: OscillatorType, freq: number, o: ToneOptions): void {
  const osc = t.ctx.createOscillator();
  osc.type = type;
  const attack = o.attack ?? 0.005;
  const hold = o.hold ?? 0;
  const end = at + attack + hold + o.decay;
  osc.frequency.setValueAtTime(freq, at);
  if (o.to !== undefined) osc.frequency.exponentialRampToValueAtTime(o.to, end);
  const g = envelope(t, at, o.peak, attack, hold, o.decay);
  osc.connect(g).connect(o.out ?? t.out);
  if (o.out) o.out.connect(t.out);
  osc.start(at);
  osc.stop(end + 0.02);
}

/** A bell: a sine with two partials that fade faster. */
function bell(t: FxTarget, at: number, freq: number, decay: number, peak: number): void {
  tone(t, at, 'sine', freq, { peak, attack: 0.003, decay });
  tone(t, at, 'sine', freq * 2.76, { peak: peak * 0.25, attack: 0.002, decay: decay * 0.35 });
  tone(t, at, 'sine', freq * 5.4, { peak: peak * 0.1, attack: 0.001, decay: decay * 0.15 });
}

/** A soft chord of detuned saw waves with an opening low-pass filter. */
function pad(t: FxTarget, at: number, freqs: number[], length: number, peak: number, open = 3200): void {
  const lp = filter(t, 'lowpass', 600, 1.5);
  lp.frequency.setValueAtTime(600, at);
  lp.frequency.exponentialRampToValueAtTime(open, at + 0.25);
  lp.frequency.exponentialRampToValueAtTime(500, at + length);
  const g = envelope(t, at, peak / Math.sqrt(freqs.length), 0.03, 0.1, length);
  lp.connect(g).connect(t.out);
  for (const f of freqs) {
    for (const detune of [-7, 7]) {
      const osc = t.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      osc.detune.value = detune;
      osc.connect(lp);
      osc.start(at);
      osc.stop(at + length + 0.2);
    }
  }
}

interface NoiseOptions {
  type: BiquadFilterType;
  freq: number;
  freqTo?: number;
  q?: number;
  peak: number;
  attack?: number;
  decay: number;
}

function noiseHit(t: FxTarget, at: number, o: NoiseOptions): void {
  const attack = o.attack ?? 0.002;
  const src = noiseSource(t, at, attack + o.decay + 0.02);
  const f = filter(t, o.type, o.freq, o.q ?? 0.7);
  if (o.freqTo !== undefined) {
    f.frequency.setValueAtTime(o.freq, at);
    f.frequency.exponentialRampToValueAtTime(o.freqTo, at + attack + o.decay);
  }
  src.connect(f).connect(envelope(t, at, o.peak, attack, 0, o.decay)).connect(t.out);
}

function noiseSource(t: FxTarget, at: number, length: number): AudioBufferSourceNode {
  const src = t.ctx.createBufferSource();
  src.buffer = t.noise;
  const offset = Math.random() * Math.max(0, t.noise.duration - length);
  src.start(at, offset, length);
  return src;
}

function filter(t: FxTarget, type: BiquadFilterType, freq: number, q: number): BiquadFilterNode {
  const f = t.ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

/** Gain node with attack, hold and exponential decay. */
function envelope(t: FxTarget, at: number, peak: number, attack: number, hold: number, decay: number): GainNode {
  const g = t.ctx.createGain();
  const p = Math.max(0.0002, peak);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(p, at + attack);
  if (hold > 0) g.gain.setValueAtTime(p, at + attack + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + hold + decay);
  g.gain.setValueAtTime(0, at + attack + hold + decay + 0.005);
  return g;
}

const SATURATION = (() => {
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 512 - 1) * 3;
    curve[i] = (0.8 * Math.tanh(x)) / Math.tanh(3);
  }
  return curve;
})();

/**
 * Soft clipping for deep booms. It adds overtones, so a phone speaker, which
 * cannot play the low fundamental, still plays the boom.
 */
function saturate(t: FxTarget): WaveShaperNode {
  const shaper = t.ctx.createWaveShaper();
  shaper.curve = SATURATION;
  shaper.oversample = '2x';
  return shaper;
}

/** Two seconds of white noise, used by all noise sounds. */
export function createNoise(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * 2), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}
