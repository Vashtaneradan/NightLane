import { DriveVoice, gliderVoice, SlipVoice, type DriveInput, type GliderVoice } from './drive.ts';
import { createNoise, EFFECT_BUS, playEffect, type EffectName, type EffectOptions } from './effects.ts';
import { playLevelTone } from './level.ts';
import type { CarSoundOutput, RaceSoundOutput } from './raceSound.ts';
import { clamp01, loadSoundSettings, saveSoundSettings, type SoundSettings } from './settings.ts';

type Bus = 'drive' | 'fx' | 'ui';

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  buses: Record<Bus, GainNode>;
  noise: AudioBuffer;
}

/**
 * The audio of this device (KONZEPT.md, sections 8.6 and 9).
 *
 * Browsers, and iOS above all, allow sound only after a tap. The engine makes
 * its AudioContext at the first tap or key press anywhere on the page, so the
 * button to join a room also turns the sound on. Before that, all calls do
 * nothing.
 *
 *   drive ─┐
 *   fx    ─┼─ master ─ compressor ─ speaker
 *   ui    ─┘
 */
/** Time constant of a change of a glider's volume on this device, in s. */
const PRESENCE_GLIDE = 0.03;

/**
 * Drive and slip sound of one glider, through a gain node for its volume on
 * this device. The voices start at the first frame after the first tap.
 */
export class CarChannel implements CarSoundOutput {
  private presence = 0;
  private gain: GainNode | null = null;
  private drive: DriveVoice | null = null;
  private slip: SlipVoice | null = null;
  private last: DriveInput | null = null;

  constructor(
    private readonly engine: SoundEngine,
    private voice: GliderVoice,
  ) {}

  /** Use another glider voice at once (sound lab). */
  setVoice(voice: GliderVoice): void {
    this.voice = voice;
    if (!this.drive) return;
    this.drive.setVoice(voice);
    if (this.last) this.drive.update(this.last);
  }

  play(name: EffectName, options?: EffectOptions): void {
    this.engine.play(name, options);
  }

  setPresence(gain: number): void {
    const next = clamp01(gain);
    if (Math.abs(next - this.presence) < 0.005 && (next > 0 || this.presence === 0)) return;
    this.presence = next;
    this.gain?.gain.setTargetAtTime(next, this.gain.context.currentTime, PRESENCE_GLIDE);
  }

  setDrive(input: DriveInput): void {
    this.last = input;
    if (this.start()) this.drive?.update(input);
  }

  setSlip(slip: number, speed: number): void {
    if (this.start()) this.slip?.update(slip, speed);
  }

  stop(): void {
    this.drive?.stop();
    this.slip?.stop();
    const gain = this.gain;
    if (gain) setTimeout(() => gain.disconnect(), 1000);
    this.drive = null;
    this.slip = null;
    this.gain = null;
    this.last = null;
  }

  private start(): boolean {
    if (this.gain) return true;
    const out = this.engine.output;
    if (!out) return false;
    this.gain = out.ctx.createGain();
    this.gain.gain.value = this.presence;
    this.gain.connect(out.drive);
    this.drive = new DriveVoice(out.ctx, this.gain, out.noise, this.voice);
    this.slip = new SlipVoice(out.ctx, this.gain, out.noise);
    return true;
  }
}

export class SoundEngine {
  private graph: Graph | null = null;
  private current: SoundSettings;
  private readonly listeners = new Set<() => void>();

  constructor(
    settings: SoundSettings = loadSoundSettings(),
    private readonly persist = true,
  ) {
    this.current = { ...settings };
  }

  get settings(): Readonly<SoundSettings> {
    return this.current;
  }

  /** True after the first tap made the audio context. */
  get unlocked(): boolean {
    return this.graph !== null;
  }

  /** True when sounds play now: unlocked and switched on. */
  get active(): boolean {
    return this.graph !== null && this.current.enabled;
  }

  /** Call in a tap or key handler. Makes or wakes the audio context. */
  unlock(): void {
    if (!this.graph) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      let ctx: AudioContext;
      try {
        ctx = new Ctx({ latencyHint: 'interactive' });
      } catch {
        return;
      }
      this.graph = this.build(ctx);
      // Sound off: keep the context, but let it sleep.
      if (!this.current.enabled) void ctx.suspend().catch(() => undefined);
      this.notify();
    }
    const ctx = this.graph.ctx;
    if (this.current.enabled && ctx.state !== 'running' && !document.hidden) {
      // iOS: a short silent sound in the tap handler opens the audio output.
      const silent = ctx.createBufferSource();
      silent.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      silent.connect(ctx.destination);
      silent.start();
      ctx.resume().then(() => this.notify(), () => undefined);
    }
  }

  /** Change settings. They stay on this device. */
  update(change: Partial<SoundSettings>): void {
    const next: SoundSettings = { ...this.current, ...change };
    for (const key of ['master', 'drive', 'effects', 'ui'] as const) next[key] = clamp01(next[key]);
    this.current = next;
    if (this.persist) saveSoundSettings(next);
    this.apply();
    if (change.enabled !== undefined && this.graph) {
      if (next.enabled) this.unlock();
      else void this.graph.ctx.suspend().catch(() => undefined);
    }
    this.notify();
  }

  /** Play a short sound now. Does nothing before the first tap or when the sound is off. */
  play(name: EffectName, options?: EffectOptions): void {
    const g = this.graph;
    if (!g || !this.current.enabled) return;
    let out: AudioNode = g.buses[EFFECT_BUS[name]];
    const gain = options?.gain ?? 1;
    if (!(gain > 0)) return;
    if (gain < 1) {
      const node = g.ctx.createGain();
      node.gain.value = gain;
      node.connect(out);
      out = node;
    }
    playEffect({ ctx: g.ctx, out, noise: g.noise }, name, options);
  }

  createDrive(voice: GliderVoice): DriveVoice | null {
    const g = this.graph;
    return g ? new DriveVoice(g.ctx, g.buses.drive, g.noise, voice) : null;
  }

  createSlip(): SlipVoice | null {
    const g = this.graph;
    return g ? new SlipVoice(g.ctx, g.buses.drive, g.noise) : null;
  }

  /**
   * A short rev of a glider's drive, about 1.3 s: "this is how your glider
   * sounds". A new preview stops the one before.
   */
  preview(glider: number): void {
    this.stopPreview?.();
    if (!this.active) return;
    const drive = this.createDrive(gliderVoice(glider));
    if (!drive) return;
    const steps: [number, number, boolean][] = [
      [0, 0, true],
      [120, 0.35, true],
      [350, 0.75, true],
      [650, 0.6, false],
      [950, 0.25, false],
    ];
    const timers = steps.map(([ms, speed, gas]) => setTimeout(() => drive.update({ speed, gas, power: 1 }), ms));
    const stop = (): void => {
      timers.forEach(clearTimeout);
      clearTimeout(end);
      drive.stop(0.25);
      if (this.stopPreview === stop) this.stopPreview = null;
    };
    const end = setTimeout(stop, 1100);
    this.stopPreview = stop;
  }

  private stopPreview: (() => void) | null = null;

  /**
   * Test tone of the volume matching (KONZEPT.md, section 8.10) in delayMs,
   * through the master volume like all sounds of the game. Returns a
   * function that stops it, or null when the sound is off or not unlocked.
   */
  levelTone(delayMs: number): (() => void) | null {
    const g = this.graph;
    if (!g || !this.current.enabled) return null;
    if (g.ctx.state !== 'running') void g.ctx.resume().catch(() => undefined);
    // The speaker plays a bit after the context time: start earlier by that.
    const reported = g.ctx.outputLatency || g.ctx.baseLatency || 0;
    const latency = Number.isFinite(reported) ? Math.min(0.3, Math.max(0, reported)) : 0;
    return playLevelTone(g.ctx, g.master, g.ctx.currentTime + Math.max(0.02, delayMs / 1000 - latency));
  }

  /**
   * Output for the race sound. gliders gives the glider of each car, for its
   * drive sound. The drive of a car starts at its first frame after the first
   * tap, so a race that starts before it is not silent for the rest of the race.
   */
  raceOutput(gliders: readonly number[]): RaceSoundOutput {
    const channels = new Map<number, CarChannel>();
    return {
      play: (name, options) => this.play(name, options),
      car: (index) => {
        let channel = channels.get(index);
        if (!channel) {
          channel = new CarChannel(this, gliderVoice(gliders[index] ?? index));
          channels.set(index, channel);
        }
        return channel;
      },
      stop: () => {
        for (const channel of channels.values()) channel.stop();
        channels.clear();
      },
    };
  }

  /** The node graph after the first tap, for the car channels. */
  get output(): { ctx: AudioContext; drive: AudioNode; noise: AudioBuffer } | null {
    const g = this.graph;
    return g ? { ctx: g.ctx, drive: g.buses.drive, noise: g.noise } : null;
  }

  /** Called on each change of the settings or of the unlock state. Returns a function to stop. */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * Listen to the page: unlock at the first tap or key, pause the sound in the
   * background, and play a click for buttons in the menus.
   */
  install(doc: Document = document): () => void {
    const unlock = (): void => this.unlock();
    const gestures = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;
    for (const type of gestures) doc.addEventListener(type, unlock, { capture: true, passive: true });
    const visibility = (): void => {
      const ctx = this.graph?.ctx;
      if (!ctx) return;
      if (doc.hidden) void ctx.suspend().catch(() => undefined);
      else if (this.current.enabled) void ctx.resume().catch(() => undefined);
    };
    doc.addEventListener('visibilitychange', visibility);
    const click = (e: MouseEvent): void => {
      const name = uiSoundFor(e.target);
      if (name) this.play(name);
    };
    doc.addEventListener('click', click, true);
    return () => {
      for (const type of gestures) doc.removeEventListener(type, unlock, { capture: true });
      doc.removeEventListener('visibilitychange', visibility);
      doc.removeEventListener('click', click, true);
    };
  }

  private build(ctx: AudioContext): Graph {
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 10;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.2;
    compressor.connect(ctx.destination);
    const master = ctx.createGain();
    master.connect(compressor);
    const bus = (): GainNode => {
      const g = ctx.createGain();
      g.connect(master);
      return g;
    };
    const graph: Graph = { ctx, master, buses: { drive: bus(), fx: bus(), ui: bus() }, noise: createNoise(ctx) };
    this.graph = graph;
    this.apply();
    return graph;
  }

  private apply(): void {
    const g = this.graph;
    if (!g) return;
    const s = this.current;
    const t = g.ctx.currentTime;
    // Volume sliders feel more even with a square curve.
    g.master.gain.setTargetAtTime(s.enabled ? s.master * s.master : 0, t, 0.02);
    g.buses.drive.gain.setTargetAtTime(s.drive * s.drive, t, 0.02);
    g.buses.fx.gain.setTargetAtTime(s.effects * s.effects, t, 0.02);
    g.buses.ui.gain.setTargetAtTime(s.ui * s.ui, t, 0.02);
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }
}

/**
 * Click sound for a tapped element in the menus, or null. The race screen
 * has no buttons, so taps on the track stay silent. An element can choose its
 * sound with data-sound="select", or data-sound="" for none.
 */
export function uiSoundFor(target: EventTarget | null): EffectName | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest('[data-sound], button, .ptile, .plabel, input[type="checkbox"], select');
  if (!el || (el instanceof HTMLButtonElement && el.disabled)) return null;
  const chosen = el.getAttribute('data-sound');
  if (chosen !== null) return isUiSound(chosen) ? chosen : null;
  if (el.classList.contains('ptile') || el.classList.contains('plabel')) return 'select';
  if (el.classList.contains('primary')) return 'confirm';
  if (el.classList.contains('ghost')) return 'back';
  return 'click';
}

function isUiSound(name: string): name is 'click' | 'select' | 'confirm' | 'back' {
  return name === 'click' || name === 'select' || name === 'confirm' || name === 'back';
}

/** The sound of this device. */
export const sound = new SoundEngine();
