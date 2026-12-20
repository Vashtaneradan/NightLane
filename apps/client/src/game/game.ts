import {
  cloneWorld,
  createContext,
  createWorld,
  carGrip,
  crashTicks,
  curvatureAt,
  DEFAULT_PARAMS,
  distance,
  DT,
  hashWorld,
  step,
  TEST_TRACK,
  TICK_RATE,
  TrackGeometry,
  type CarState,
  type Lane,
  type PhysicsParams,
  type SimContext,
  type SimEvent,
  type WorldState,
} from '@nightlane/shared';
import { botGas } from './bot.ts';
import { playerColor } from './colors.ts';
import { Renderer, type CarVisual } from './renderer.ts';

export interface GameOptions {
  carCount: number;
  debug: boolean;
  /** Show the track in real mm (0.16 mm per CSS pixel), the camera follows car 1. */
  realScale: boolean;
  params?: PhysicsParams | undefined;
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
}

export interface HudState {
  tick: number;
  fps: number;
  hash: string;
  paused: boolean;
  slowMotion: boolean;
  bots: boolean;
  started: boolean;
  cars: CarHud[];
}

/** Speed of the flight after a crash decays with this rate (1/s). Display only. */
const FLIGHT_DECAY = 3;
const SPARK_TIME = 0.35;
const RESPAWN_BLINK = 0.45;
/** Distance between two points of the light trail along the lane, in mm. */
const TRAIL_STEP = 2.5;
/** Distance from the car center to the rear, in mm. */
const CAR_REAR = 4.5;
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
  private readonly geo = new TrackGeometry(TEST_TRACK);
  private readonly renderer: Renderer;
  private readonly bots: number[];
  private prevDist: number[] = [];
  private accumulator = 0;
  private time = 0;
  private hash = '';
  private flashes: ({ text: string; best: boolean; until: number } | null)[] = [];
  private sparked: boolean[] = [];
  /** Lane distance of the last light trail point of each car. */
  private trailDist: number[] = [];
  private slipWarned = false;

  private pointers = new Set<number>();
  private keys: boolean[] = [];
  private botsOn = false;
  private paused = false;
  private slowMotion = false;
  private started = false;
  private stepOnce = false;

  onHud: ((hud: HudState) => void) | null = null;

  constructor(private readonly options: GameOptions) {
    this.ctx = createContext(TEST_TRACK, options.carCount, { ...(options.params ?? DEFAULT_PARAMS) });
    this.state = createWorld(this.ctx);
    this.renderer = new Renderer(this.geo, this.ctx.lanes, { realScale: options.realScale });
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
    this.renderer.destroy();
  }

  reset(): void {
    this.state = createWorld(this.ctx);
    this.prevDist = this.state.cars.map(() => 0);
    this.flashes = this.state.cars.map(() => null);
    this.sparked = this.state.cars.map(() => false);
    this.trailDist = this.state.cars.map(() => Number.NaN);
    this.slipWarned = false;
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
      if (this.isBot(i)) return botGas(this.ctx, car, this.bots[i] ?? 0.9);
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

    const alpha = this.accumulator / DT;
    this.renderer.render(
      this.state.cars.map((c, i) => this.visual(c, i, alpha)),
      this.time,
      dt,
    );
    this.onHud?.(this.hud());
  }

  private handleEvents(events: SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'lap') {
        this.flashes[e.car] = { text: formatTime(e.lapTicks / TICK_RATE), best: e.best, until: this.time + 1.6 };
      } else if (e.type === 'crash') {
        this.sparked[e.car] = false;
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

  /** Light trail points along the lane since the last frame, so the trail follows the curves at each frame rate. */
  private trailPoints(lane: Lane, i: number, d: number): { x: number; y: number }[] {
    const last = this.trailDist[i] ?? Number.NaN;
    const points: { x: number; y: number }[] = [];
    let from = Number.isNaN(last) || d < last || d - last > 80 ? d - TRAIL_STEP : last;
    from = Math.floor(from / TRAIL_STEP) * TRAIL_STEP;
    for (let x = from + TRAIL_STEP; x <= d; x += TRAIL_STEP) {
      const p = this.geo.lanePose(lane, x - CAR_REAR);
      points.push({ x: p.x, y: p.y });
      this.trailDist[i] = x;
    }
    return points;
  }

  /** Position and look of a car in this frame, including the flight after a crash. */
  private visual(car: CarState, i: number, alpha: number): CarVisual {
    const lane = this.ctx.lanes[car.lane] as Lane;
    const braking = !car.gas && car.v > 20;

    if (car.crashTicksLeft === 0) {
      const now = distance(this.ctx, car);
      const prev = this.prevDist[i] ?? now;
      // No interpolation over a jump (respawn or reset).
      const d = Math.abs(now - prev) < 50 ? prev + (now - prev) * alpha : now;
      return {
        pose: this.geo.lanePose(lane, d),
        alpha: 1,
        slip: car.slip,
        gas: car.gas,
        braking,
        trail: true,
        trailPoints: this.trailPoints(lane, i, d),
      };
    }

    const total = crashTicks(this.ctx.params);
    const t = Math.max(0, (total - car.crashTicksLeft + alpha) / TICK_RATE);
    const remaining = car.crashTicksLeft / TICK_RATE;
    const start = this.geo.lanePose(lane, car.crashS);

    // In the last moment before the respawn, the car blinks at the crash point.
    if (remaining < RESPAWN_BLINK) {
      const on = Math.floor(t * 14) % 2 === 0;
      this.trailDist[i] = distance(this.ctx, car) - TRAIL_STEP;
      return { pose: start, alpha: on ? 0.9 : 0.15, slip: 0, gas: false, braking: false, trail: false, trailPoints: [] };
    }

    // The car flies out on the tangent and spins (KONZEPT.md, section 4.2 and 8.3).
    const flown = (car.crashV * (1 - Math.exp(-FLIGHT_DECAY * t))) / FLIGHT_DECAY;
    const k = curvatureAt(lane, car.crashS);
    const spinDir = k >= 0 ? -1 : 1;
    const pose = {
      x: start.x + flown * Math.cos(start.heading),
      y: start.y + flown * Math.sin(start.heading),
      heading: start.heading + spinDir * 4 * (1 - Math.exp(-3 * t)),
    };
    let sparks: { x: number; y: number } | undefined;
    if (!this.sparked[i] && t >= SPARK_TIME) {
      this.sparked[i] = true;
      sparks = { x: pose.x, y: pose.y };
    }
    const fade = Math.min(1, Math.max(0, (remaining - RESPAWN_BLINK) / 0.3));
    // During the flight one trail point per frame is sufficient.
    const rear = { x: pose.x - CAR_REAR * Math.cos(pose.heading), y: pose.y - CAR_REAR * Math.sin(pose.heading) };
    return { pose, alpha: fade, slip: 0.6, gas: false, braking: false, trail: fade > 0.5, trailPoints: [rear], sparks };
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
      cars: this.state.cars.map((c, i) => {
        const flash = this.flashes[i];
        return {
          color: playerColor(i),
          laps: c.laps,
          lapTime: (this.state.tick - c.lapStartTick) / TICK_RATE,
          lastLap: c.lastLapTicks / TICK_RATE,
          bestLap: c.bestLapTicks / TICK_RATE,
          crashes: c.crashes,
          grip: carGrip(this.ctx.params, c.assist),
          assist: c.assist,
          slip: c.slip,
          load: c.load,
          v: c.v,
          gas: c.gas,
          crashed: c.crashTicksLeft > 0,
          bot: this.isBot(i),
          flash: flash && flash.until > this.time ? { text: flash.text, best: flash.best } : null,
        };
      }),
    };
  }

  /** Copy of the current state, for tests in the browser console. */
  snapshot(): WorldState {
    return cloneWorld(this.state);
  }
}

function vibrate(ms: number): void {
  // iOS Safari has no Vibration API (KONZEPT.md, section 9).
  if ('vibrate' in navigator) navigator.vibrate(ms);
}

export function formatTime(seconds: number): string {
  return `${seconds.toFixed(2).replace('.', ',')} s`;
}
