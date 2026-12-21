/**
 * Volume matching of the devices (KONZEPT.md, section 8.10): the test tone
 * that each device plays, and the microphone of the device that measures.
 *
 * The test tone is pink noise in the band of the game sound (300 Hz to
 * 5 kHz), like the noise that a hi-fi receiver uses to calibrate its
 * speakers. Noise does not depend on a single frequency, so a resonance of
 * one speaker or of the room does not change the result much. All devices
 * play the same digital signal through the same chain, so only the volume
 * of the device and its speaker make the difference.
 */
import { LEVEL_TONE_MS, type LevelReading } from '@nightlane/shared';

/** Band of the test tone and of the measurement, in Hz. */
export const LEVEL_BAND_LOW = 300;
export const LEVEL_BAND_HIGH = 5000;
/**
 * Level of the test tone before the master volume, as RMS (1 = full scale).
 * After the master volume and the compressor, the tone has -20 dB in its
 * band: as loud as a glider with gas at 60 to 90 % of its top speed
 * (-17 to -27 dB), so not too loud (KONZEPT.md, section 8.10).
 */
export const LEVEL_TONE_RMS = 0.13;
/** A tone counts as heard when it is at least this much above the noise of the room, in dB. */
export const LEVEL_HEARD_DB = 6;
/** Fade in and out of the test tone, in s. */
const TONE_FADE = 0.04;

/** Pink noise, 2 s, RMS 1. The same on all devices (fixed seed). */
function pinkNoise(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.round(ctx.sampleRate * 2);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 12345;
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  let sum = 0;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = (seed / 0x100000000) * 2 - 1;
    // Filter of Paul Kellet: white noise to pink noise (-3 dB per octave).
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    const v = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    data[i] = v;
    sum += v * v;
  }
  const scale = 1 / Math.sqrt(sum / length);
  for (let i = 0; i < length; i++) data[i] = (data[i] as number) * scale;
  return buffer;
}

const pinkCache = new WeakMap<BaseAudioContext, AudioBuffer>();

/** Two filters for the band of the test tone, the first one to connect to. */
function band(ctx: BaseAudioContext): { input: BiquadFilterNode; output: BiquadFilterNode } {
  const high = ctx.createBiquadFilter();
  high.type = 'highpass';
  high.frequency.value = LEVEL_BAND_LOW;
  high.Q.value = 0.707;
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = LEVEL_BAND_HIGH;
  low.Q.value = 0.707;
  high.connect(low);
  return { input: high, output: low };
}

/**
 * Play the test tone at context time at, for LEVEL_TONE_MS, into out.
 * Returns a function that stops it.
 */
export function playLevelTone(ctx: BaseAudioContext, out: AudioNode, at: number): () => void {
  let buffer = pinkCache.get(ctx);
  if (!buffer) {
    buffer = pinkNoise(ctx);
    pinkCache.set(ctx, buffer);
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const { input, output } = band(ctx);
  const env = ctx.createGain();
  const length = LEVEL_TONE_MS / 1000;
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(LEVEL_TONE_RMS, at + TONE_FADE);
  env.gain.setValueAtTime(LEVEL_TONE_RMS, at + length - TONE_FADE);
  env.gain.linearRampToValueAtTime(0, at + length);
  src.connect(input);
  output.connect(env);
  env.connect(out);
  src.start(at);
  src.stop(at + length + 0.05);
  src.onended = () => env.disconnect();
  return () => {
    try {
      src.stop();
    } catch {
      // Not started or already stopped.
    }
    env.disconnect();
  };
}

/** Power of the microphone signal in the band of the tone at a time (performance.now), as mean square. */
export interface PowerSample {
  t: number;
  p: number;
}

/** A time window in ms (performance.now). */
export interface TimeWindow {
  start: number;
  end: number;
}

/** Level in dB of a mean square. */
export function powerDb(p: number): number {
  return 10 * Math.log10(Math.max(p, 1e-16));
}

/** Median of the power in a window, or null without samples. The median ignores a short click or cough. */
function windowPower(samples: readonly PowerSample[], w: TimeWindow): number | null {
  const ps = samples.filter((s) => s.t >= w.start && s.t <= w.end).map((s) => s.p);
  if (ps.length === 0) return null;
  ps.sort((a, b) => a - b);
  const mid = ps.length >> 1;
  return ps.length % 2 === 1 ? (ps[mid] as number) : ((ps[mid - 1] as number) + (ps[mid] as number)) / 2;
}

/**
 * Levels of the tones from the samples of the microphone. The noise of the
 * room comes from a window before the first tone and is taken away from the
 * power of each tone. A tone that is not LEVEL_HEARD_DB above the noise was
 * not heard (db null).
 */
export function analyzeLevels(
  samples: readonly PowerSample[],
  noiseWindow: TimeWindow,
  tones: readonly (TimeWindow & { player: string })[],
): { noise: number; levels: LevelReading[] } {
  const all = samples.map((s) => s.p).sort((a, b) => a - b);
  // Without samples before the first tone: the quietest samples are the room.
  const noiseP = windowPower(samples, noiseWindow) ?? all[Math.floor(all.length * 0.1)] ?? 1e-16;
  const heard = 10 ** (LEVEL_HEARD_DB / 10);
  const levels = tones.map(({ player, start, end }): LevelReading => {
    const p = windowPower(samples, { start, end });
    if (p === null || p < noiseP * heard) return { player, db: null };
    return { player, db: Math.round(powerDb(p - noiseP) * 10) / 10 };
  });
  return { noise: Math.round(powerDb(noiseP) * 10) / 10, levels };
}

/** Why the microphone does not work. */
export class MicError extends Error {
  constructor(
    readonly kind: 'insecure' | 'missing' | 'denied',
    message: string,
  ) {
    super(message);
  }
}

type SessionType = 'auto' | 'playback' | 'transient' | 'transient-solo' | 'ambient' | 'play-and-record';
interface AudioSessionLike {
  type: SessionType;
}

/** Audio session of Safari (iOS 16.4 and later), or null. */
function audioSession(): AudioSessionLike | null {
  const s = (navigator as unknown as { audioSession?: AudioSessionLike }).audioSession;
  return s && typeof s.type === 'string' ? s : null;
}

/** Interval of the samples of the microphone, in ms. */
const SAMPLE_MS = 20;

/**
 * Microphone of the device that measures. It records the power of the
 * signal in the band of the tone, about every 20 ms.
 *
 * On iPhone and iPad, Safari plays Web Audio quieter while the microphone
 * is on, and sometimes after it too. Thus this device does not play a tone
 * in its own pass, the microphone stops at once after the pass, and the
 * audio session goes back to its type before (KONZEPT.md, section 8.10).
 */
export class LevelMic {
  readonly samples: PowerSample[] = [];
  /** Last level in dB, for the meter. */
  last = -Infinity;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private sessionBefore: SessionType | null = null;
  private stopped = false;

  /** Call in a tap handler: it asks for the microphone. */
  async start(): Promise<void> {
    const media = navigator.mediaDevices;
    if (!media?.getUserMedia) {
      if (!window.isSecureContext) throw new MicError('insecure', 'Das Mikrofon geht nur über HTTPS. Öffne die Seite mit https:// (lokal: pnpm dev:https).');
      throw new MicError('missing', 'Dieser Browser gibt kein Mikrofon frei.');
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) throw new MicError('missing', 'Dieser Browser hat kein Web Audio.');
    // The context first, while the tap still counts (iOS).
    const ctx = new Ctx();
    this.ctx = ctx;
    void ctx.resume().catch(() => undefined);
    const session = audioSession();
    if (session) {
      this.sessionBefore = session.type;
      try {
        session.type = 'play-and-record';
      } catch {
        // Not allowed: keep the type.
      }
    }
    let stream: MediaStream;
    try {
      stream = await media.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) {
      this.stop();
      const name = e instanceof DOMException ? e.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') throw new MicError('denied', 'Das Mikrofon ist nicht erlaubt. Erlaube es in den Einstellungen des Browsers und versuche es noch einmal.');
      throw new MicError('missing', 'Kein Mikrofon gefunden.');
    }
    if (this.stopped) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    this.stream = stream;
    await ctx.resume().catch(() => undefined);
    const src = ctx.createMediaStreamSource(stream);
    const { input, output } = band(ctx);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    // Safari only runs nodes that lead to the speaker: a silent gain closes the path.
    const sink = ctx.createGain();
    sink.gain.value = 0;
    src.connect(input);
    output.connect(analyser);
    analyser.connect(sink);
    sink.connect(ctx.destination);
    const buf = new Float32Array(analyser.fftSize);
    // The samples of a read are the last fftSize samples: their middle is half of that earlier.
    const half = (analyser.fftSize / ctx.sampleRate) * 500;
    this.timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const p = sum / buf.length;
      this.samples.push({ t: performance.now() - half, p });
      this.last = powerDb(p);
    }, SAMPLE_MS);
  }

  /** Microphone off, context closed, audio session back. */
  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    const session = audioSession();
    if (session && this.sessionBefore !== null) {
      try {
        session.type = this.sessionBefore;
      } catch {
        // Keep it.
      }
    }
    this.sessionBefore = null;
  }
}
