/**
 * Drive sound of a glider (KONZEPT.md, sections 8.6 and 8.8): an electric
 * hover turbine, made live with the Web Audio API. No audio files.
 *
 * Layers:
 *   core    two detuned oscillators through a resonant low-pass filter
 *   body    a sine on the pitch of the core, for headphones and laptops
 *   whine   the turbine, a sine some octaves above the core, with vibrato
 *   air     band-pass noise that grows with the speed
 *   pulse   a slow tremolo on core and body, the "hover" beat
 *
 * Phone speakers play almost nothing under 300 Hz. The pitch is clear on a
 * phone from the harmonics of the core and from the whine.
 */

export interface GliderVoice {
  name: string;
  /** Pitch of the core at rest, in Hz. */
  base: number;
  /** Pitch at top speed as a multiple of base. */
  range: number;
  wave: OscillatorType;
  /** Detune of the second core oscillator, in cents. Large values give a beat. */
  detune: number;
  /** Resonance of the core filter. */
  q: number;
  /** Cutoff of the core filter at full gas, as a multiple of the core pitch. */
  bright: number;
  /** Pitch of the whine as a multiple of the core pitch. */
  whine: number;
  /** Level of the whine, 0 to 1. */
  whineLevel: number;
  /** Level of the air noise at top speed, 0 to 1. */
  air: number;
  /** Rate of the hover pulse at rest and at top speed, in Hz. */
  pulseRest: number;
  pulseTop: number;
  /** Depth of the hover pulse, 0 to 1. */
  pulseDepth: number;
  /** Level of the body sine, 0 to 1. */
  body: number;
}

/**
 * One voice for each glider, in the order of VEHICLES in game/vehicles.ts
 * (KONZEPT.md, section 8.8). A test makes sure that the names agree.
 */
export const GLIDER_VOICES: readonly Readonly<GliderVoice>[] = [
  // Long, thin and high, like a needle.
  { name: 'Nadel', base: 104, range: 4.2, wave: 'square', detune: 6, q: 7, bright: 10, whine: 8, whineLevel: 0.5, air: 0.55, pulseRest: 10, pulseTop: 30, pulseDepth: 0.15, body: 0.3 },
  // Two engines that beat against each other.
  { name: 'Zwilling', base: 74, range: 3.4, wave: 'sawtooth', detune: 28, q: 6, bright: 8, whine: 5, whineLevel: 0.5, air: 0.45, pulseRest: 6, pulseTop: 18, pulseDepth: 0.2, body: 0.5 },
  // Wide crescent with two engines far apart: soft and wide.
  { name: 'Sichel', base: 70, range: 3.3, wave: 'sawtooth', detune: 20, q: 4, bright: 7, whine: 5.5, whineLevel: 0.5, air: 0.55, pulseRest: 5, pulseTop: 14, pulseDepth: 0.25, body: 0.5 },
  // Round head and one engine in the tail: warm, with much air.
  { name: 'Komet', base: 82, range: 3.6, wave: 'triangle', detune: 12, q: 6, bright: 9, whine: 6, whineLevel: 0.55, air: 0.65, pulseRest: 7, pulseTop: 22, pulseDepth: 0.3, body: 0.6 },
  // Broad rear with two engines: deep and growling.
  { name: 'Dreizack', base: 56, range: 3.2, wave: 'sawtooth', detune: 11, q: 8, bright: 5, whine: 3.5, whineLevel: 0.45, air: 0.7, pulseRest: 5, pulseTop: 16, pulseDepth: 0.3, body: 0.8 },
  // Star with facets: a ringing tone.
  { name: 'Stern', base: 88, range: 3.5, wave: 'triangle', detune: 18, q: 12, bright: 7, whine: 7.5, whineLevel: 0.65, air: 0.35, pulseRest: 5, pulseTop: 15, pulseDepth: 0.35, body: 0.4 },
  // Sister of the Nadel: even lighter and higher.
  { name: 'Feder', base: 116, range: 4.4, wave: 'square', detune: 5, q: 6, bright: 11, whine: 9, whineLevel: 0.45, air: 0.5, pulseRest: 11, pulseTop: 32, pulseDepth: 0.12, body: 0.2 },
  // One big engine behind a wide bar: heavy, with a slow beat.
  { name: 'Hammer', base: 62, range: 3, wave: 'sawtooth', detune: 14, q: 3, bright: 6, whine: 4.5, whineLevel: 0.4, air: 0.6, pulseRest: 4, pulseTop: 12, pulseDepth: 0.4, body: 0.7 },
  // Pincers: a mechanical buzz.
  { name: 'Zange', base: 78, range: 3.4, wave: 'square', detune: 22, q: 8, bright: 7, whine: 6.5, whineLevel: 0.4, air: 0.4, pulseRest: 8, pulseTop: 24, pulseDepth: 0.3, body: 0.4 },
  // A blade on one side: a cutting whine.
  { name: 'Sense', base: 94, range: 3.8, wave: 'sawtooth', detune: 16, q: 6, bright: 10, whine: 7, whineLevel: 0.7, air: 0.5, pulseRest: 6, pulseTop: 20, pulseDepth: 0.2, body: 0.35 },
  // Racing drone with four pods: a fast rotor buzz.
  { name: 'Vierling', base: 100, range: 3.6, wave: 'square', detune: 32, q: 5, bright: 9, whine: 5, whineLevel: 0.55, air: 0.45, pulseRest: 14, pulseTop: 40, pulseDepth: 0.45, body: 0.3 },
];

export function gliderVoice(i: number): GliderVoice {
  const n = GLIDER_VOICES.length;
  return { ...(GLIDER_VOICES[((i % n) + n) % n] as GliderVoice) };
}

/** What the drive sound follows. */
export interface DriveInput {
  /** Speed divided by the top speed, 0 to 1. */
  speed: number;
  gas: boolean;
  /** 1 = the drive runs, 0 = off (after a crash or after the race). */
  power: number;
  /**
   * Revving while the glider stands at the start lights, 0 to 1: it raises
   * the pitch, the whine and the brightness like speed, without air noise.
   */
  rev?: number;
}

/** At full revving, the drive sounds like this part of the top speed. */
export const REV_TOP = 0.8;

/** Target values of all layers. Pure function, so it can be tested without Web Audio. */
export interface DriveTargets {
  freq: number;
  cutoff: number;
  core: number;
  body: number;
  whineFreq: number;
  whine: number;
  airFreq: number;
  air: number;
  pulseRate: number;
  pulseDepth: number;
}

export function driveTargets(input: DriveInput, v: GliderVoice): DriveTargets {
  const speed = clamp(input.speed, 0, 1);
  // Turbine speed: the speed, or the revving at the start lights.
  const s = Math.max(speed, REV_TOP * clamp(input.rev ?? 0, 0, 1));
  const load = input.gas ? 1 : 0;
  const power = clamp(input.power, 0, 1);
  // Without power the turbine sinks to half its rest pitch.
  const running = v.base * (1 + (v.range - 1) * s) * (input.gas ? 1.04 : 0.97);
  const freq = running * (0.5 + 0.5 * power);
  const openness = 0.3 + 0.45 * load + 0.25 * s;
  const cutoff = Math.min(16000, freq * (1.5 + (v.bright - 1.5) * openness));
  const core = power * (0.32 + 0.38 * s + 0.3 * load * (0.4 + 0.6 * s));
  return {
    freq,
    cutoff,
    core,
    body: power * v.body * (0.7 + 0.3 * load),
    whineFreq: freq * v.whine,
    whine: power * v.whineLevel * (0.08 + 0.92 * s * Math.sqrt(s)) * (0.45 + 0.55 * load),
    airFreq: 600 + 3400 * speed,
    air: v.air * speed * speed,
    pulseRate: v.pulseRest + (v.pulseTop - v.pulseRest) * s,
    pulseDepth: clamp(v.pulseDepth * (1 - 0.5 * s), 0, 0.95),
  };
}

/** Level of each core wave, so that all waves are about equally loud (a square wave has the most energy). */
const WAVE_GAIN: Record<OscillatorType, number> = { sawtooth: 1, triangle: 1, sine: 0.82, square: 0.58, custom: 1 };

/** Time constants of the glides, in seconds. Up is faster than down, like a turbine. */
const UP = 0.05;
const DOWN = 0.14;
const LEVEL = 0.04;

/** The drive sound of one glider. */
export class DriveVoice {
  private readonly coreA: OscillatorNode;
  private readonly coreB: OscillatorNode;
  private readonly filter: BiquadFilterNode;
  private readonly coreGain: GainNode;
  private readonly bodyOsc: OscillatorNode;
  private readonly bodyGain: GainNode;
  private readonly pulse: GainNode;
  private readonly pulseLfo: OscillatorNode;
  private readonly pulseAmount: GainNode;
  private readonly whineOsc: OscillatorNode;
  private readonly vibrato: OscillatorNode;
  private readonly vibratoAmount: GainNode;
  private readonly whineGain: GainNode;
  private readonly air: AudioBufferSourceNode;
  private readonly airFilter: BiquadFilterNode;
  private readonly airGain: GainNode;
  private readonly out: GainNode;
  private readonly last = new Map<AudioParam, number>();
  private stopped = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    destination: AudioNode,
    noise: AudioBuffer,
    private voice: GliderVoice,
  ) {
    const c = ctx;
    const t = c.currentTime;
    this.out = c.createGain();
    this.out.gain.setValueAtTime(0, t);
    this.out.gain.setTargetAtTime(0.5, t, 0.08);
    this.out.connect(destination);

    this.pulse = c.createGain();
    this.pulse.connect(this.out);
    this.pulseLfo = c.createOscillator();
    this.pulseAmount = c.createGain();
    this.pulseLfo.connect(this.pulseAmount).connect(this.pulse.gain);

    this.coreA = c.createOscillator();
    this.coreB = c.createOscillator();
    this.filter = c.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.coreGain = c.createGain();
    this.coreGain.gain.value = 0;
    this.coreA.connect(this.filter);
    this.coreB.connect(this.filter);
    this.filter.connect(this.coreGain).connect(this.pulse);

    this.bodyOsc = c.createOscillator();
    this.bodyOsc.type = 'sine';
    this.bodyGain = c.createGain();
    this.bodyGain.gain.value = 0;
    this.bodyOsc.connect(this.bodyGain).connect(this.pulse);

    this.whineOsc = c.createOscillator();
    this.whineOsc.type = 'sine';
    this.vibrato = c.createOscillator();
    this.vibrato.frequency.value = 5.5;
    this.vibratoAmount = c.createGain();
    this.vibrato.connect(this.vibratoAmount).connect(this.whineOsc.frequency);
    this.whineGain = c.createGain();
    this.whineGain.gain.value = 0;
    this.whineOsc.connect(this.whineGain).connect(this.out);

    this.air = c.createBufferSource();
    this.air.buffer = noise;
    this.air.loop = true;
    this.airFilter = c.createBiquadFilter();
    this.airFilter.type = 'bandpass';
    this.airFilter.Q.value = 0.7;
    this.airGain = c.createGain();
    this.airGain.gain.value = 0;
    this.air.connect(this.airFilter).connect(this.airGain).connect(this.out);

    this.setVoice(voice);
    const start = driveTargets({ speed: 0, gas: false, power: 1 }, voice);
    this.coreA.frequency.value = start.freq;
    this.coreB.frequency.value = start.freq;
    this.bodyOsc.frequency.value = start.freq;
    this.whineOsc.frequency.value = start.whineFreq;
    this.filter.frequency.value = start.cutoff;
    for (const node of [this.coreA, this.coreB, this.bodyOsc, this.whineOsc, this.vibrato, this.pulseLfo]) node.start(t);
    this.air.start(t, Math.random() * noise.duration);
  }

  /** Change the glider. The oscillators keep running. */
  setVoice(voice: GliderVoice): void {
    this.voice = { ...voice };
    this.coreA.type = voice.wave;
    this.coreB.type = voice.wave;
    this.coreB.detune.value = voice.detune;
    this.filter.Q.value = voice.q;
  }

  update(input: DriveInput): void {
    if (this.stopped) return;
    const d = driveTargets(input, this.voice);
    const prev = this.last.get(this.coreA.frequency) ?? d.freq;
    const tc = d.freq >= prev ? UP : DOWN;
    this.glide(this.coreA.frequency, d.freq, tc);
    this.glide(this.coreB.frequency, d.freq, tc);
    this.glide(this.bodyOsc.frequency, d.freq, tc);
    this.glide(this.whineOsc.frequency, d.whineFreq, tc);
    this.glide(this.vibratoAmount.gain, d.whineFreq * 0.004, tc);
    this.glide(this.filter.frequency, d.cutoff, input.gas ? 0.03 : 0.09);
    this.glide(this.coreGain.gain, d.core * 0.42 * WAVE_GAIN[this.voice.wave], LEVEL);
    this.glide(this.bodyGain.gain, d.body * 0.3, LEVEL);
    this.glide(this.whineGain.gain, d.whine * 0.16, LEVEL);
    this.glide(this.airFilter.frequency, d.airFreq, 0.1);
    this.glide(this.airGain.gain, d.air * 0.5, 0.08);
    this.glide(this.pulseLfo.frequency, d.pulseRate, 0.1);
    this.glide(this.pulse.gain, 1 - d.pulseDepth / 2, 0.1);
    this.glide(this.pulseAmount.gain, d.pulseDepth / 2, 0.1);
  }

  /** Fade out and free the nodes. */
  stop(fade = 0.15): void {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0, t, fade / 3);
    const end = t + fade + 0.05;
    for (const node of [this.coreA, this.coreB, this.bodyOsc, this.whineOsc, this.vibrato, this.pulseLfo, this.air]) node.stop(end);
    this.air.onended = () => this.out.disconnect();
  }

  /** Glide to a value. Skips tiny changes, so the automation list stays short. */
  private glide(param: AudioParam, value: number, tc: number): void {
    const last = this.last.get(param);
    if (last !== undefined && Math.abs(value - last) <= Math.abs(last) * 0.002 + 1e-5) return;
    this.last.set(param, value);
    param.setTargetAtTime(value, this.ctx.currentTime, tc);
  }
}

/**
 * Sound when the glider slips (KONZEPT.md, sections 4.2 and 8.6): the
 * stabilizers squeal and grind. The level follows the slip meter.
 */
export class SlipVoice {
  private readonly squeal: OscillatorNode;
  private readonly vibrato: OscillatorNode;
  private readonly vibratoAmount: GainNode;
  private readonly squealFilter: BiquadFilterNode;
  private readonly squealGain: GainNode;
  private readonly hiss: AudioBufferSourceNode;
  private readonly hissGain: GainNode;
  private readonly chatter: OscillatorNode;
  private readonly chatterAmount: GainNode;
  private readonly grind: GainNode;
  private readonly out: GainNode;
  private readonly last = new Map<AudioParam, number>();
  private stopped = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    destination: AudioNode,
    noise: AudioBuffer,
  ) {
    const c = ctx;
    const t = c.currentTime;
    this.out = c.createGain();
    this.out.gain.value = 1;
    this.out.connect(destination);

    this.squeal = c.createOscillator();
    this.squeal.type = 'sawtooth';
    this.squeal.frequency.value = 1300;
    this.vibrato = c.createOscillator();
    this.vibrato.frequency.value = 11;
    this.vibratoAmount = c.createGain();
    this.vibratoAmount.gain.value = 40;
    this.vibrato.connect(this.vibratoAmount).connect(this.squeal.frequency);
    this.squealFilter = c.createBiquadFilter();
    this.squealFilter.type = 'bandpass';
    this.squealFilter.Q.value = 12;
    this.squealFilter.frequency.value = 1300;
    this.squealGain = c.createGain();
    this.squealGain.gain.value = 0;
    this.squeal.connect(this.squealFilter).connect(this.squealGain).connect(this.out);

    this.hiss = c.createBufferSource();
    this.hiss.buffer = noise;
    this.hiss.loop = true;
    const hissFilter = c.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.value = 4200;
    hissFilter.Q.value = 1;
    this.grind = c.createGain();
    this.grind.gain.value = 0.5;
    this.chatter = c.createOscillator();
    this.chatter.type = 'square';
    this.chatter.frequency.value = 27;
    this.chatterAmount = c.createGain();
    this.chatterAmount.gain.value = 0.5;
    this.chatter.connect(this.chatterAmount).connect(this.grind.gain);
    this.hissGain = c.createGain();
    this.hissGain.gain.value = 0;
    this.hiss.connect(hissFilter).connect(this.grind).connect(this.hissGain).connect(this.out);

    for (const node of [this.squeal, this.vibrato, this.chatter]) node.start(t);
    this.hiss.start(t, Math.random() * noise.duration);
  }

  /** slip is the slip meter (0 to 1), speed the speed divided by the top speed. */
  update(slip: number, speed: number): void {
    if (this.stopped) return;
    const t = slipTargets(slip, speed);
    this.glide(this.squeal.frequency, t.freq, 0.05);
    this.glide(this.squealFilter.frequency, t.freq, 0.05);
    this.glide(this.vibratoAmount.gain, t.freq * 0.03, 0.05);
    this.glide(this.chatter.frequency, t.chatter, 0.1);
    this.glide(this.squealGain.gain, t.squeal, 0.03);
    this.glide(this.hissGain.gain, t.hiss, 0.03);
  }

  stop(fade = 0.1): void {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, fade / 3);
    const end = t + fade + 0.05;
    for (const node of [this.squeal, this.vibrato, this.chatter, this.hiss]) node.stop(end);
    this.hiss.onended = () => this.out.disconnect();
  }

  private glide(param: AudioParam, value: number, tc: number): void {
    const last = this.last.get(param);
    if (last !== undefined && Math.abs(value - last) <= Math.abs(last) * 0.002 + 1e-5) return;
    this.last.set(param, value);
    param.setTargetAtTime(value, this.ctx.currentTime, tc);
  }
}

export interface SlipTargets {
  freq: number;
  chatter: number;
  squeal: number;
  hiss: number;
}

/** Target values of the slip sound. Silent under 8 % slip and when the glider stands still. */
export function slipTargets(slip: number, speed: number): SlipTargets {
  const s = clamp(slip, 0, 1);
  const level = smoothstep(0.08, 1, s);
  const moving = clamp(speed * 4, 0, 1);
  return {
    freq: 1300 + 1100 * s,
    chatter: 18 + 22 * s,
    squeal: 0.22 * level * Math.sqrt(level) * moving,
    hiss: 0.3 * level * moving,
  };
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
