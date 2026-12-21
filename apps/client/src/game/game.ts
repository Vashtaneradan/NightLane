import {
  cloneWorld,
  createContext,
  createWorld,
  carBaseGrip,
  carGrip,
  DEFAULT_PARAMS,
  GLIDER_STATS,
  STANDARD_GLIDER,
  distance,
  DT,
  hashWorld,
  step,
  TEST_TRACK,
  TICK_RATE,
  TrackGeometry,
  type CarState,
  type GliderStats,
  type Lane,
  type TileRect,
  type TrackDef,
  type PhysicsParams,
  type SimContext,
  type SimEvent,
  type WorldState,
  topSpeed,
  trackScale,
} from '@nightlane/shared';
import { sound } from '../audio/engine.ts';
import { onlyCar, RaceSound } from '../audio/raceSound.ts';
import { botGas } from './bot.ts';
import { CarPresenter } from './presenter.ts';
import { playerColor } from './colors.ts';
import { Renderer, type CarVisual } from './renderer.ts';

export interface GameOptions {
  carCount: number;
  debug: boolean;
  /** Show the track in real mm (0.16 mm per CSS pixel), the camera follows car 1. */
  realScale: boolean;
  params?: PhysicsParams | undefined;
  /** Track to drive. Default: the test track. */
  track?: TrackDef | undefined;
  /** Virtual devices to show as outlines on the track (debug view of the device line). */
  devices?: readonly TileRect[] | undefined;
  /** Glider of each car (index into VEHICLES). Default: the car index. */
  vehicles?: readonly number[] | undefined;
  /**
   * Properties of each glider number (KONZEPT.md, section 8.9). Default:
   * GLIDER_STATS. null: the properties are off, all cars drive the same.
   */
  gliders?: readonly GliderStats[] | null | undefined;
}

export interface CarHud {
  color: string;
  laps: number;
  lapTime: number;
  lastLap: number;
  bestLap: number;
  crashes: number;
  /** Grip limit with the driving aid, in mm/s². */
  grip: number;
  /** Level of the driving aid, 0 to 1. */
  assist: number;
  slip: number;
  load: number;
  v: number;
  gas: boolean;
  crashed: boolean;
  bot: boolean;
  flash: { text: string; best: boolean } | null;
  /** Shield of the glider (KONZEPT.md, section 8.9). shieldMax 0: the glider properties are off. */
  shield: number;
  shieldMax: number;
  damaged: boolean;
  cleanLaps: number;
}

export interface HudState {
  tick: number;
  fps: number;
  hash: string;
  paused: boolean;
  slowMotion: boolean;
  bots: boolean;
  started: boolean;
  /** Laps without a crash that repair a damaged glider. */
  repairLaps: number;
  cars: CarHud[];
}

/** Slip level for the warning vibration (KONZEPT.md, section 4.2). */
const SLIP_WARN = 0.5;
/** Keys that change a focused slider in the debug panel. */
const SLIDER_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

/**
 * Runs the simulation with a fixed tick, reads the input and gives the
 * renderer and the HUD what they show.
 */
export class Game {
  readonly ctx: SimContext;
  private state: WorldState;
  private readonly geo: TrackGeometry;
  private readonly renderer: Renderer;
  private readonly bots: number[];
  private prevDist: number[] = [];
  private accumulator = 0;
  private time = 0;
  private hash = '';
  private readonly presenter: CarPresenter;
  private flashes: ({ text: string; best: boolean; until: number } | null)[] = [];
  private slipWarned = false;
  /** Sound of car 1 (KONZEPT.md, section 8.6). */
  private readonly sound: RaceSound;

  private pointers = new Set<number>();
  private keys: boolean[] = [];
  private botsOn = false;
  private paused = false;
  private slowMotion = false;
  private started = false;
  private stepOnce = false;

  onHud: ((hud: HudState) => void) | null = null;

  constructor(private readonly options: GameOptions) {
    const track = options.track ?? TEST_TRACK;
    this.geo = new TrackGeometry(track);
    // Each car has the properties of its glider (KONZEPT.md, section 8.9), unless the options switch them off with null.
    const table = options.gliders === undefined ? GLIDER_STATS : options.gliders;
    this.ctx = createContext(track, options.carCount, { ...(options.params ?? DEFAULT_PARAMS) }, 0, table ? this.carGliders(table) : null);
    this.state = createWorld(this.ctx);
    this.renderer = new Renderer(this.geo, this.ctx.lanes, {
      view: options.realScale ? 'follow' : 'fit',
      devices: options.devices,
      vehicles: options.vehicles,
      // In the view with virtual devices, car 1 shows its lane like on its own device.
      own: options.devices ? 0 : undefined,
    });
    this.presenter = new CarPresenter(this.ctx, this.geo);
    // Car 1 has the glider of color 1 unless ?gleiter chooses one. On one device, only car 1 makes sound.
    this.sound = new RaceSound(sound.raceOutput(options.vehicles ?? [0]), 0);
    // Each bot drives with a slightly different safety margin.
    this.bots = this.ctx.lanes.map((_, i) => 0.8 + ((i * 37) % 17) / 100);
    this.reset();
  }

  async mount(host: HTMLElement): Promise<void> {
    await this.renderer.init(host);
    this.renderer.app.ticker.add((ticker) => this.frame(ticker.deltaMS));
    host.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.releaseAll);
    host.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  destroy(): void {
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.releaseAll);
    this.sound.destroy();
    this.renderer.destroy();
  }

  reset(): void {
    this.state = createWorld(this.ctx);
    this.prevDist = this.state.cars.map(() => 0);
    this.flashes = this.state.cars.map(() => null);
    this.presenter.reset();
    this.slipWarned = false;
    this.sound.reset();
    this.renderer.reset();
    this.accumulator = 0;
    this.hash = hashWorld(this.state);
    // The clock starts with the first gas input.
    this.started = false;
  }

  setParam(key: keyof PhysicsParams, value: number): void {
    this.ctx.params[key] = value;
  }

  setParams(params: PhysicsParams): void {
    Object.assign(this.ctx.params, params);
  }

  /** Glider number of car i. */
  vehicleOf(i: number): number {
    return this.options.vehicles?.[i] ?? i;
  }

  /**
   * New glider properties from the debug panel (KONZEPT.md, section 8.9): stats
   * of each glider number, or null for no properties. A change of the switch
   * starts the race again, so each car starts with a full shield.
   */
  setGliders(stats: readonly GliderStats[] | null): void {
    const wasOn = this.ctx.gliders !== null;
    this.ctx.gliders = stats ? this.carGliders(stats) : null;
    if (wasOn !== (stats !== null)) this.reset();
  }

  /** Properties of the glider of each car, from the properties of each glider number. */
  private carGliders(stats: readonly GliderStats[]): GliderStats[] {
    return Array.from({ length: this.options.carCount }, (_, i) => ({
      ...(stats[this.vehicleOf(i)] ?? (GLIDER_STATS[STANDARD_GLIDER] as GliderStats)),
    }));
  }

  // ---------------------------------------------------------------- input

  private onPointerDown = (e: PointerEvent): void => {
    this.pointers.add(e.pointerId);
    this.started = true;
    e.preventDefault();
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
  };

  private releaseAll = (): void => {
    this.pointers.clear();
    this.keys = [];
  };

  private keyToCar(e: KeyboardEvent): number {
    if (e.code === 'Space' || e.code === 'ArrowUp') return 0;
    const m = /^(Digit|Numpad)([1-6])$/.exec(e.code);
    if (!m) return -1;
    const car = Number(m[2]) - 1;
    return car < this.options.carCount ? car : -1;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    // A focused slider keeps its own keys. All other keys still drive the cars.
    if (e.target instanceof HTMLInputElement && SLIDER_KEYS.has(e.code)) return;
    const car = this.keyToCar(e);
    if (car >= 0) {
      this.keys[car] = true;
      this.started = true;
      e.preventDefault();
      return;
    }
    if (e.repeat) return;
    switch (e.code) {
      case 'KeyR':
        this.reset();
        break;
      case 'KeyP':
        if (this.options.debug) this.paused = !this.paused;
        break;
      case 'KeyN':
        if (this.options.debug && this.paused) this.stepOnce = true;
        break;
      case 'KeyZ':
        if (this.options.debug) this.slowMotion = !this.slowMotion;
        break;
      case 'KeyB':
        if (this.options.debug) {
          this.botsOn = !this.botsOn;
          this.started = true;
        }
        break;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    const car = this.keyToCar(e);
    if (car >= 0) this.keys[car] = false;
  };

  private isBot(i: number): boolean {
    // Car 1 is always the player. With bots on, the bots drive all other cars.
    return this.botsOn && i > 0 && !this.keys[i];
  }

  private inputs(): boolean[] {
    return this.state.cars.map((car, i) => {
      if (this.isBot(i)) return botGas(this.ctx, car, this.bots[i] ?? 0.9, i);
      if (i === 0 && this.pointers.size > 0) return true;
      return this.keys[i] === true;
    });
  }

  // ----------------------------------------------------------------- loop

  private frame(deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.1);
    this.time += dt;

    if (!this.started) {
      this.accumulator = 0;
    } else if (!this.paused) {
      this.accumulator += dt * (this.slowMotion ? 0.25 : 1);
    } else if (this.stepOnce) {
      this.accumulator += DT;
      this.stepOnce = false;
    }

    let steps = 0;
    while (this.accumulator >= DT && steps < 24) {
      this.prevDist = this.state.cars.map((c) => distance(this.ctx, c));
      this.handleEvents(step(this.ctx, this.state, this.inputs()));
      this.accumulator -= DT;
      steps++;
      if (this.state.tick % 30 === 0) this.hash = hashWorld(this.state);
    }
    if (steps === 24) this.accumulator = 0;
    this.warnSlip();
    const own = this.state.cars[0];
    this.sound.frame(this.time, own ? [{ car: own, lane: this.ctx.lanes[own.lane] as Lane, maxSpeed: topSpeed(this.ctx), presence: 1 }] : []);

    const alpha = this.accumulator / DT;
    this.renderer.render(
      this.state.cars.map((c, i) => this.visual(c, i, alpha)),
      this.time,
      dt,
    );
    this.onHud?.(this.hud());
  }

  private handleEvents(events: SimEvent[]): void {
    this.sound.events(events, onlyCar(0), this.state.cars, topSpeed(this.ctx));
    for (const e of events) {
      if (e.type === 'lap') {
        this.flashes[e.car] = { text: formatTime(e.lapTicks / TICK_RATE), best: e.best, until: this.time + 1.6 };
      } else if (e.type === 'crash') {
        this.presenter.crashed(e.car);
        if (e.car === 0) vibrate(60);
      }
    }
  }

  /** Short vibration when car 1 starts to slip, before the crash. Android only. */
  private warnSlip(): void {
    const car = this.state.cars[0];
    if (!car) return;
    if (!this.slipWarned && car.slip >= SLIP_WARN && car.crashTicksLeft === 0) {
      this.slipWarned = true;
      vibrate(25);
    } else if (this.slipWarned && car.slip < SLIP_WARN * 0.6) {
      this.slipWarned = false;
    }
  }

  /** Position and look of a car in this frame, including the flight after a crash. */
  private visual(car: CarState, i: number, alpha: number): CarVisual {
    const now = distance(this.ctx, car);
    const prev = this.prevDist[i] ?? now;
    // No interpolation over a jump (respawn or reset).
    const d = car.crashTicksLeft === 0 && Math.abs(now - prev) < 50 ? prev + (now - prev) * alpha : now;
    return this.presenter.visual(car, i, d, alpha);
  }

  private hud(): HudState {
    return {
      tick: this.state.tick,
      fps: Math.round(this.renderer.app.ticker.FPS),
      hash: this.hash,
      paused: this.paused,
      slowMotion: this.slowMotion,
      bots: this.botsOn,
      started: this.started,
      repairLaps: this.ctx.params.repairLaps,
      cars: this.state.cars.map((c, i) => {
        const flash = this.flashes[i];
        return {
          color: playerColor(i),
          laps: c.laps,
          lapTime: (this.state.tick - c.lapStartTick) / TICK_RATE,
          lastLap: c.lastLapTicks / TICK_RATE,
          bestLap: c.bestLapTicks / TICK_RATE,
          crashes: c.crashes,
          grip: carGrip(this.ctx.params, c.assist, carBaseGrip(this.ctx, i, c), trackScale(this.ctx.track)),
          assist: c.assist,
          slip: c.slip,
          load: c.load,
          v: c.v,
          gas: c.gas,
          crashed: c.crashTicksLeft > 0,
          bot: this.isBot(i),
          flash: flash && flash.until > this.time ? { text: flash.text, best: flash.best } : null,
          shield: c.shield,
          shieldMax: this.ctx.gliders?.[i]?.shield ?? 0,
          damaged: c.damaged,
          cleanLaps: c.cleanLaps,
        };
      }),
    };
  }

  /** Copy of the current state, for tests in the browser console. */
  snapshot(): WorldState {
    return cloneWorld(this.state);
  }
}

export function vibrate(ms: number): void {
  // iOS Safari has no Vibration API (KONZEPT.md, section 9).
  if ('vibrate' in navigator) navigator.vibrate(ms);
}

/** Time with the unit: "12,34 s". A no-break space keeps the unit on the line of the number. */
export function formatTime(seconds: number): string {
  return `${seconds.toFixed(2).replace('.', ',')}\u00a0s`;
}
