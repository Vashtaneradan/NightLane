/**
 * Drive sound of a glider (KONZEPT.md, sections 8.6 and 8.8): an electric
 * hover turbine, made live with the Web Audio API. No audio files.
 *
 * Layers:
 *   core    two detuned oscillators through a resonant low-pass filter
 *   body    a sine on the pitch of the core, for headphones and laptops
 *   whine   the turbine, a sine some octaves above the core, with vibrato
 *   air     band-pass noise that grows with the speed
 *   pulse   a tremolo on core, body and rumble, the "hover" beat. A square
 *           pulse chops the sound
 *   rumble  a saturated sub-octave for heavy gliders, so that phones play
 *           its overtones
 *   strain  "too low a gear": a harsh, saturated copy of the core and a
 *           flutter of the pitch near the top
 *   rattle  noise clicks that the pulse chops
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
  /** Shape of the hover pulse: a sine is a soft beat, a square chops the sound. */
  pulseWave: OscillatorType;
  /** Level of the rumble, 0 to 1: a saturated sub-octave under the core. */
  rumble: number;
  /**
   * "Too low a gear, too fast", 0 to 1: the pitch goes up early, the core
   * gets harsh with the revs, and near the top the pitch flutters.
   */
  strain: number;
  /** Level of the rattle, 0 to 1: noise clicks that the pulse chops. */
  rattle: number;
  /** What the voice sounds like, for the sound lab (German). */
  sound: string;
}

/**
 * One voice for each glider, in the order of VEHICLES in game/vehicles.ts
 * (KONZEPT.md, sections 8.6, 8.8 and 8.9). A test makes sure that the names
 * agree. The heavier the glider, the deeper the base pitch: 188 Hz minus the
 * weight up to a weight of 100, then 1.3 Hz less for each point above 100.
 */
export const GLIDER_VOICES: readonly Readonly<GliderVoice>[] = [
  // Weight 82. Long, thin and high, like a needle: a clean, high jet.
  { name: 'Stiletto', sound: 'hoch und sauber wie eine kleine Düse', base: 106, range: 4.2, wave: 'square', detune: 6, q: 7, bright: 10, whine: 8, whineLevel: 0.55, air: 0.55, pulseRest: 10, pulseTop: 30, pulseDepth: 0.12, pulseWave: 'sine', body: 0.3, rumble: 0, strain: 0, rattle: 0 },
  // Weight 115. Two engines that beat against each other.
  { name: 'Pollux', sound: 'zwei Motoren, die gegeneinander schweben', base: 68, range: 3.4, wave: 'sawtooth', detune: 34, q: 6, bright: 8, whine: 5, whineLevel: 0.5, air: 0.45, pulseRest: 6, pulseTop: 18, pulseDepth: 0.2, pulseWave: 'sine', body: 0.5, rumble: 0.35, strain: 0, rattle: 0 },
  // Weight 120. Wide crescent with two engines far apart: soft and wide, with a rumble.
  { name: 'Nightjar', sound: 'weich und breit, wummert leicht', base: 62, range: 3.3, wave: 'sawtooth', detune: 20, q: 4, bright: 7, whine: 5.5, whineLevel: 0.45, air: 0.6, pulseRest: 4.5, pulseTop: 13, pulseDepth: 0.3, pulseWave: 'sine', body: 0.55, rumble: 0.5, strain: 0, rattle: 0 },
  // Weight 104. Round head and one engine in the tail: warm, with much air.
  { name: 'Redeye', sound: 'warm, mit viel Luft', base: 83, range: 3.6, wave: 'triangle', detune: 12, q: 6, bright: 9, whine: 6, whineLevel: 0.55, air: 0.7, pulseRest: 7, pulseTop: 22, pulseDepth: 0.3, pulseWave: 'sine', body: 0.6, rumble: 0.15, strain: 0, rattle: 0 },
  // Weight 135, the heaviest. Broad rear with two engines: the deepest, growls and rumbles.
  { name: 'Neptune', sound: 'am tiefsten, grollt und wummert', base: 42, range: 3.3, wave: 'sawtooth', detune: 11, q: 8, bright: 6, whine: 4.5, whineLevel: 0.45, air: 0.7, pulseRest: 3, pulseTop: 10, pulseDepth: 0.5, pulseWave: 'sine', body: 0.8, rumble: 1, strain: 0, rattle: 0 },
  // Weight 100, the reference. Star with facets: a ringing tone.
  { name: 'Shuriken', sound: 'klingt wie eine Glocke', base: 88, range: 3.5, wave: 'triangle', detune: 18, q: 12, bright: 7, whine: 7.5, whineLevel: 0.65, air: 0.35, pulseRest: 5, pulseTop: 15, pulseDepth: 0.35, pulseWave: 'sine', body: 0.4, rumble: 0, strain: 0, rattle: 0 },
  // Weight 75, the lightest. Sister of the Stiletto, but in too low a gear: spins up early and screams.
  { name: 'Mosquito', sound: 'zu kleiner Gang: dreht früh hoch und kreischt', base: 113, range: 5, wave: 'square', detune: 5, q: 9, bright: 12, whine: 9, whineLevel: 0.5, air: 0.45, pulseRest: 11, pulseTop: 32, pulseDepth: 0.1, pulseWave: 'sine', body: 0.2, rumble: 0, strain: 0.9, rattle: 0 },
  // Weight 128. One big engine behind a wide bar: heavy, with a slow, deep beat.
  { name: 'Hammerhead', sound: 'schwer, langsames tiefes Wummern', base: 51, range: 3, wave: 'sawtooth', detune: 14, q: 3, bright: 7, whine: 4.5, whineLevel: 0.4, air: 0.6, pulseRest: 2.5, pulseTop: 8, pulseDepth: 0.6, pulseWave: 'sine', body: 0.7, rumble: 0.9, strain: 0, rattle: 0 },
  // Weight 110. Pincers: a mechanical rattle, like loose sheet metal.
  { name: 'Antares', sound: 'rattert wie loses Blech', base: 75, range: 3.4, wave: 'square', detune: 22, q: 8, bright: 7, whine: 6.5, whineLevel: 0.35, air: 0.4, pulseRest: 9, pulseTop: 28, pulseDepth: 0.7, pulseWave: 'square', body: 0.4, rumble: 0, strain: 0, rattle: 1 },
  // Weight 92. A blade on one side: a cutting whine.
  { name: 'Shortcut', sound: 'schneidendes Pfeifen', base: 96, range: 3.8, wave: 'sawtooth', detune: 16, q: 6, bright: 10, whine: 7, whineLevel: 0.75, air: 0.5, pulseRest: 6, pulseTop: 20, pulseDepth: 0.2, pulseWave: 'sine', body: 0.35, rumble: 0, strain: 0, rattle: 0 },
  // Weight 86. Racing drone with four pods: a fast, buzzing rotor.
  { name: 'Dragonfly', sound: 'sirrt wie die Rotoren einer Renn-Drohne', base: 102, range: 3.6, wave: 'square', detune: 32, q: 5, bright: 9, whine: 5, whineLevel: 0.55, air: 0.45, pulseRest: 16, pulseTop: 48, pulseDepth: 0.45, pulseWave: 'sawtooth', body: 0.3, rumble: 0, strain: 0, rattle: 0.2 },
];

/** Version of GLIDER_VOICES. Raise it when the voices change: the sound lab then drops tuned values of the old voices. */
export const VOICE_VERSION = 2;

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
  rumbleFreq: number;
  rumble: number;
  /** Level of the harsh copy of the core, and how hard it is driven into the saturation. */
  crunch: number;
  crunchDrive: number;
  /** Depth of the pitch flutter of the core, in Hz. */
  flutter: number;
  rattle: number;
  rattleFreq: number;
}

export function driveTargets(input: DriveInput, v: GliderVoice): DriveTargets {
  const speed = clamp(input.speed, 0, 1);
  // Turbine speed: the speed, or the revving at the start lights.
  const turbine = Math.max(speed, REV_TOP * clamp(input.rev ?? 0, 0, 1));
  // With strain the revs go up early, like an engine in too low a gear.
  const strain = clamp(v.strain ?? 0, 0, 1);
  const s = Math.pow(turbine, 1 - 0.45 * strain);
  const load = input.gas ? 1 : 0;
  const power = clamp(input.power, 0, 1);
  // Without power the turbine sinks to half its rest pitch.
  const running = v.base * (1 + (v.range - 1) * s) * (input.gas ? 1.04 : 0.97);
  const freq = running * (0.5 + 0.5 * power);
  const openness = 0.3 + 0.45 * load + 0.25 * s;
  const cutoff = Math.min(16000, freq * (1.5 + (v.bright - 1.5) * openness));
  const core = power * (1 - 0.15 * strain) * (0.32 + 0.38 * s + 0.3 * load * (0.4 + 0.6 * s));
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
    // A soft pulse smooths out with the speed, less so with a rumble. A chopping pulse (square or saw) keeps on rattling.
    pulseDepth: clamp(v.pulseDepth * (1 - (chops(v.pulseWave) ? 0.15 : 0.5 - 0.25 * clamp(v.rumble ?? 0, 0, 1)) * s), 0, 0.95),
    rumbleFreq: freq * 0.5,
    rumble: power * clamp(v.rumble ?? 0, 0, 1) * (0.55 + 0.45 * load) * (1 - 0.15 * s),
    crunch: power * strain * smoothstep(0.3, 1, s) * (0.4 + 0.6 * load),
    crunchDrive: 2 + 8 * s,
    flutter: power * strain * smoothstep(0.75, 1, s) * (0.3 + 0.7 * load) * freq * 0.03,
    rattle: power * clamp(v.rattle ?? 0, 0, 1) * (0.3 + 0.7 * s) * (0.5 + 0.5 * load),
    rattleFreq: 1200 + 2400 * s,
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
  /** Layers for the character of a glider. They start at their first use, so a plain voice costs nothing more. */
  private rumble: { osc: OscillatorNode; gain: GainNode } | null = null;
  private strain: { drive: GainNode; gain: GainNode; flutter: GainNode; flutterWhine: GainNode } | null = null;
  private rattle: { filter: BiquadFilterNode; gain: GainNode } | null = null;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly out: GainNode;
  private readonly last = new Map<AudioParam, number>();
  private stopped = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    destination: AudioNode,
    private readonly noise: AudioBuffer,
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
    this.sources.push(this.coreA, this.coreB, this.bodyOsc, this.whineOsc, this.vibrato, this.pulseLfo, this.air);
  }

  /** Change the glider. The oscillators keep running. */
  setVoice(voice: GliderVoice): void {
    this.voice = { ...voice };
    this.coreA.type = voice.wave;
    this.coreB.type = voice.wave;
    this.coreB.detune.value = voice.detune;
    this.filter.Q.value = voice.q;
    this.pulseLfo.type = voice.pulseWave ?? 'sine';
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
    if (d.rumble > 0) this.rumble ??= this.makeRumble(d.rumbleFreq);
    if (this.rumble) {
      this.glide(this.rumble.osc.frequency, d.rumbleFreq, tc);
      this.glide(this.rumble.gain.gain, d.rumble * 0.3, LEVEL);
    }
    if (d.crunch > 0 || d.flutter > 0) this.strain ??= this.makeStrain();
    if (this.strain) {
      this.glide(this.strain.drive.gain, d.crunchDrive, LEVEL);
      this.glide(this.strain.gain.gain, d.crunch * 0.05, LEVEL);
      this.glide(this.strain.flutter.gain, d.flutter, 0.08);
      this.glide(this.strain.flutterWhine.gain, d.flutter * this.voice.whine, 0.08);
    }
    if (d.rattle > 0) this.rattle ??= this.makeRattle(d.rattleFreq);
    if (this.rattle) {
      this.glide(this.rattle.filter.frequency, d.rattleFreq, 0.1);
      this.glide(this.rattle.gain.gain, d.rattle * 0.5, LEVEL);
    }
  }

  /**
   * Rumble: a saw one octave under the core, saturated. On a phone speaker,
   * which plays nothing that low, it is a fast train of growling pulses.
   */
  private makeRumble(freq: number): { osc: OscillatorNode; gain: GainNode } {
    const c = this.ctx;
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    const drive = c.createGain();
    drive.gain.value = 1.5;
    const shaper = c.createWaveShaper();
    shaper.curve = softClipCurve();
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1100;
    filter.Q.value = 0.7;
    const gain = c.createGain();
    gain.gain.value = 0;
    osc.connect(drive).connect(shaper).connect(filter).connect(gain).connect(this.pulse);
    this.start(osc);
    return { osc, gain };
  }

  /** Strain: a harsh, saturated copy of the core, and a flutter of all pitches near the top. */
  private makeStrain(): { drive: GainNode; gain: GainNode; flutter: GainNode; flutterWhine: GainNode } {
    const c = this.ctx;
    const drive = c.createGain();
    drive.gain.value = 2;
    const shaper = c.createWaveShaper();
    shaper.curve = softClipCurve();
    const gain = c.createGain();
    gain.gain.value = 0;
    this.filter.connect(drive).connect(shaper).connect(gain).connect(this.pulse);
    const lfo = c.createOscillator();
    lfo.frequency.value = 13;
    const flutter = c.createGain();
    flutter.gain.value = 0;
    lfo.connect(flutter);
    flutter.connect(this.coreA.frequency);
    flutter.connect(this.coreB.frequency);
    flutter.connect(this.bodyOsc.frequency);
    const flutterWhine = c.createGain();
    flutterWhine.gain.value = 0;
    lfo.connect(flutterWhine).connect(this.whineOsc.frequency);
    this.start(lfo);
    return { drive, gain, flutter, flutterWhine };
  }

  /** Rattle: band-pass noise, which the pulse chops from fully off to fully on. */
  private makeRattle(freq: number): { filter: BiquadFilterNode; gain: GainNode } {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = 1.5;
    const gate = c.createGain();
    gate.gain.value = 0.5;
    const amount = c.createGain();
    amount.gain.value = 0.5;
    this.pulseLfo.connect(amount).connect(gate.gain);
    const gain = c.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gate).connect(gain).connect(this.out);
    this.start(src, Math.random() * this.noise.duration);
    return { filter, gain };
  }

  private start(node: AudioScheduledSourceNode, offset?: number): void {
    if (node instanceof AudioBufferSourceNode) node.start(this.ctx.currentTime, offset);
    else node.start(this.ctx.currentTime);
    this.sources.push(node);
  }

  /** Fade out and free the nodes. */
  stop(fade = 0.15): void {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0, t, fade / 3);
    const end = t + fade + 0.05;
    for (const node of this.sources) node.stop(end);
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

function chops(wave: OscillatorType | undefined): boolean {
  return wave === 'square' || wave === 'sawtooth';
}

/** A soft clip curve (tanh) for the saturation of rumble and strain. */
function softClipCurve(): Float32Array<ArrayBuffer> {
  if (clipCurve) return clipCurve;
  const n = 1024;
  clipCurve = new Float32Array(n);
  for (let i = 0; i < n; i++) clipCurve[i] = Math.tanh(((i / (n - 1)) * 2 - 1) * 3) / Math.tanh(3);
  return clipCurve;
}
let clipCurve: Float32Array<ArrayBuffer> | null = null;

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
