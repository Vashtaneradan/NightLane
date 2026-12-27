import {
  RollbackSim,
  carMaxSpeed,
  createContext,
  createWorld,
  distance,
  HISTORY_TICKS,
  pauseTiming,
  raceCountdown,
  raceStands,
  raceTick,
  resumeTiming,
  TICK_RATE,
  TrackGeometry,
  type InputChange,
  type Lane,
  type RaceSetup,
  type RaceTiming,
  type SimContext,
  type SimEvent,
  type WorldState,
  topSpeed,
  trackScale,
} from '@nightlane/shared';
import { sound } from '../audio/engine.ts';
import { presenceAt, RaceSound } from '../audio/raceSound.ts';
import type { RaceMessage, ResultMessage, Session } from '../net/session.ts';
import { playerColor, playerColorName } from './colors.ts';
import { formatTime, vibrate } from './game.ts';
import { kmh, placeHud, racePlaces, type HudPlacement, type Insets, type KeepClear } from './hud.ts';
import { CarPresenter } from './presenter.ts';
import { Renderer, type CarVisual } from './renderer.ts';
import { OPEN_S } from './startSign.ts';
import { winWave } from './winWave.ts';

export interface NetHudState {
  /** Seconds until the race starts, or until it goes on after a pause. 0 while it runs. */
  countdown: number;
  /** True before the start, false in the countdown after a pause. */
  beforeStart: boolean;
  /** -1 when this device has no car. */
  car: number;
  color: string;
  /** Name of the color and of the player of this device. */
  colorName: string;
  name: string;
  laps: number;
  totalLaps: number;
  lapTime: number;
  /** Place in the race, 1 is the first, of placeCount cars. */
  place: number;
  placeCount: number;
  /** Speed of the own glider in km/h (KONZEPT.md, section 8.4). */
  kmh: number;
  /** Top speed of the own glider in km/h, without damage. */
  kmhTop: number;
  /** Top speed now in km/h. Lower than kmhTop while the glider is damaged. */
  kmhLimit: number;
  crashes: number;
  slip: number;
  /** Shield of the own glider (KONZEPT.md, section 8.9). shieldMax 0: the glider properties are off. */
  shield: number;
  shieldMax: number;
  damaged: boolean;
  cleanLaps: number;
  repairLaps: number;
  finished: boolean;
  /** Time of the lap that just ended, for a short time. best: a new best lap. */
  flash: { text: string; best: boolean } | null;
  /** Form and place of the HUD on the screen, where it does not cover the road. */
  placement: HudPlacement;
  /** Place of the start line, if it is on this screen. The number of the countdown must not cover it. */
  keepClear: KeepClear | null;
  stats: NetStats;
}

export interface NetStats {
  fps: number;
  tick: number;
  /** Server time minus local time, in ms. */
  offset: number;
  rtt: number;
  rollbacksPerSec: number;
  /** Hash checks with the server: equal and different. */
  hashOk: number;
  hashBad: number;
  resyncs: number;
}

/** Shown corrections after a rollback decay with this rate (1/s), so other cars do not jump (KONZEPT.md, section 3.3). */
const CORRECTION_DECAY = 12;
/** Larger corrections are shown as a jump. */
const MAX_CORRECTION_MM = 60;
/** When the clock goes back a little, the race waits for it. From this many ticks on, it goes back too. */
const MAX_AHEAD_TICKS = 30;
const SLIP_WARN = 0.5;
/**
 * The HUD stays off the road and its sidewalk with the lamps: half the road
 * width plus this value in mm, times the zoom of the track (KONZEPT.md, section 8.4).
 */
const HUD_ROAD_MARGIN_MM = 3;
/** Additional distance between the sidewalk and the HUD, in CSS px. */
const HUD_ROAD_GAP_PX = 4;
/** Free space around the road at the start line, in mm. The number of the countdown does not cover it. */
const START_CLEAR_MM = 12;

/**
 * The race on one device of many (KONZEPT.md, sections 3 and 7.4).
 *
 * All devices simulate all cars. Each device shows only its own tile of the
 * world, at the same server time. So a car that leaves one screen comes into
 * the next screen at the same moment.
 */
export class NetGame {
  readonly ctx: SimContext;
  private readonly sim: RollbackSim;
  private readonly geo: TrackGeometry;
  private readonly renderer: Renderer;
  private readonly presenter: CarPresenter;
  private readonly car: number;
  private readonly tile: RaceSetup['tiles'][number] | undefined;
  private seq = Date.now();
  private gas = false;
  /** Tick of the last own input, so the own inputs stay in order. */
  private lastInputTick = 0;
  private pointers = new Set<number>();
  private corrections: number[];
  private flash: { text: string; best: boolean; until: number } | null = null;
  private slipWarned = false;
  private pendingHashes: { tick: number; hash: string }[] = [];
  /** Own inputs that the server has not confirmed yet: seq and tick. */
  private readonly unconfirmed = new Map<number, number>();
  private resyncAsked = 0;
  private ended = false;
  /** Start and pauses of the race. */
  private timing: RaceTiming;
  /** No connection: the race stands on this device, until the server sends the race again. */
  private offline = false;
  /** Back in the race, but the state of the server is not here yet. */
  private loading = false;
  private time = 0;
  private stats: NetStats = { fps: 0, tick: 0, offset: 0, rtt: 0, rollbacksPerSec: 0, hashOk: 0, hashBad: 0, resyncs: 0 };
  private rollbackWindow = { at: 0, count: 0 };
  /** Sound of the gliders on the screen of this device (KONZEPT.md, section 8.6). */
  private readonly sound: RaceSound;
  /** Gas of each car from the latest inputs, for the revving at the start lights. */
  private readonly inputGas: boolean[];
  /** Points on the centerline of the road, in mm. */
  private readonly roadPoints: readonly { x: number; y: number }[];
  private placement: HudPlacement = { form: 'wide', x: 12, y: 12, free: true };
  private keepClear: KeepClear | null = null;
  /** The device asks for less motion. */
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Screen size and turn of the last placement. A change places the HUD again. */
  private placementKey = '';
  /** Invisible element that gives the safe area of the screen. */
  private insetProbe: HTMLElement | null = null;

  onHud: ((hud: NetHudState) => void) | null = null;

  constructor(
    private readonly session: Session,
    private readonly setup: RaceSetup,
    you: string,
  ) {
    this.ctx = createContext(setup.track, setup.cars.length, { ...setup.params }, setup.laps, setup.gliders);
    this.sim = new RollbackSim(this.ctx, createWorld(this.ctx));
    this.geo = new TrackGeometry(setup.track);
    this.car = setup.cars.indexOf(you);
    this.timing = { startAt: setup.startAt, from: setup.from, stopAt: setup.stopAt };
    this.tile = setup.tiles.find((t) => t.player === you);
    const players = setup.cars.map((id) => session.state.lobby?.players.find((p) => p.id === id));
    const colors = players.map((p) => p?.color ?? 0);
    const vehicles = players.map((p, i) => p?.vehicle ?? colors[i] ?? 0);
    this.renderer = new Renderer(this.geo, this.ctx.lanes, {
      view: this.tile ? 'tile' : 'fit',
      colors,
      vehicles,
      own: this.car >= 0 ? this.car : undefined,
    });
    this.presenter = new CarPresenter(this.ctx, this.geo);
    this.presenter.reset();
    this.corrections = setup.cars.map(() => 0);
    this.inputGas = setup.cars.map(() => false);
    // Each glider sounds on the device that shows it, with the voice of its glider (KONZEPT.md, section 8.6).
    this.sound = new RaceSound(sound.raceOutput(vehicles), setup.laps);
    this.roadPoints = this.geo.sampleOffsetLine(0, 2).map((p) => ({ x: p.x, y: p.y }));
  }

  async mount(host: HTMLElement): Promise<void> {
    await this.renderer.init(host);
    this.renderer.prepareStart(this.setup.tiles, this.calm);
    const probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;inset:0;visibility:hidden;pointer-events:none;' +
      'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    host.appendChild(probe);
    this.insetProbe = probe;
    this.updateView();
    this.renderer.app.ticker.add((ticker) => this.frame(ticker.deltaMS));
    host.addEventListener('pointerdown', this.onPointerDown);
    host.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.releaseAll);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('resize', this.updateView);
    screen.orientation?.addEventListener('change', this.updateView);
    this.session.listenRace(this.receive);
  }

  /** Small picture of the track on this screen, for the background of the result. Null if it fails. */
  trackPicture(): string | null {
    try {
      return this.renderer.picture();
    } catch {
      return null;
    }
  }

  destroy(): void {
    this.session.unlistenRace(this.receive);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.releaseAll);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('resize', this.updateView);
    screen.orientation?.removeEventListener('change', this.updateView);
    this.insetProbe?.remove();
    this.sound.destroy();
    this.renderer.destroy();
  }

  /** The device shows its tile, turned so that the world stays fixed on the table. */
  private updateView = (): void => {
    if (!this.tile) return;
    this.renderer.setTileView({
      cx: this.tile.x + this.tile.w / 2,
      cy: this.tile.y + this.tile.h / 2,
      rotation: this.session.effectiveRotation(),
      mmPerPx: this.tile.mmPerPx,
    });
    this.placementKey = '';
  };

  /**
   * Place the HUD where the road is not (KONZEPT.md, section 8.4). Only again
   * when the size or the turn of the screen changes.
   */
  private updatePlacement(): void {
    if (!this.tile) return;
    const { width, height } = this.renderer.app.screen;
    const key = `${width}x${height}@${this.session.effectiveRotation()}`;
    if (key === this.placementKey) return;
    this.placementKey = key;
    const px = this.renderer.pxPerMm;
    this.placement = placeHud({
      width,
      height,
      insets: this.safeInsets(),
      road: this.renderer.toScreen(this.roadPoints),
      radius: (this.geo.track.width / 2 + HUD_ROAD_MARGIN_MM * trackScale(this.geo.track)) * px + HUD_ROAD_GAP_PX,
    });
    const line = this.renderer.toScreen([this.geo.segStartPose[0] as { x: number; y: number }])[0];
    const here = line && line.x > 0 && line.y > 0 && line.x < width && line.y < height;
    this.keepClear = here ? { x: line.x, y: line.y, r: (this.geo.track.width / 2 + START_CLEAR_MM) * px } : null;
  }

  /** Safe area of the screen in CSS px (notch, rounded corners, home bar). */
  private safeInsets(): Insets {
    if (!this.insetProbe) return { top: 0, right: 0, bottom: 0, left: 0 };
    const s = getComputedStyle(this.insetProbe);
    const n = (v: string): number => Number.parseFloat(v) || 0;
    return { top: n(s.paddingTop), right: n(s.paddingRight), bottom: n(s.paddingBottom), left: n(s.paddingLeft) };
  }

  // ----------------------------------------------------------------- input

  private onPointerDown = (e: PointerEvent): void => {
    this.pointers.add(e.pointerId);
    this.setGas(true);
    e.preventDefault();
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 0) this.setGas(false);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code !== 'Space' && e.code !== 'ArrowUp') return;
    e.preventDefault();
    this.setGas(true);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space' || e.code === 'ArrowUp') this.setGas(false);
  };

  private releaseAll = (): void => {
    this.pointers.clear();
    this.setGas(false);
  };

  private onVisibility = (): void => {
    if (document.hidden) this.releaseAll();
  };

  /** The own input counts at once on this device and goes to the server (KONZEPT.md, section 3.3). */
  private setGas(on: boolean): void {
    // Without a connection the input cannot count. Back in the race, a finger on the screen counts again.
    if (this.car < 0 || on === this.gas || this.ended || this.offline || this.loading) return;
    this.gas = on;
    this.inputGas[this.car] = on;
    // The tick of the input is the current server time, not the time of the last frame.
    // In a countdown and in a pause, each press and release goes to the tick where the race stands
    // (KONZEPT.md, section 5, step 5): the gliders stand, but before the start all devices hear the
    // engine. The last change counts when the race goes on.
    let tick = this.nextTick(this.session.serverNow());
    this.handleEvents(this.sim.advanceTo(tick));
    if (tick < this.lastInputTick) tick = this.lastInputTick;
    this.lastInputTick = tick;
    const change: InputChange = { car: this.car, tick, gas: on, seq: ++this.seq };
    this.unconfirmed.set(change.seq, change.tick);
    this.apply(change);
    this.session.send({ t: 'input', seq: change.seq, tick: change.tick, gas: on });
  }

  // -------------------------------------------------------------- network

  private receive = (msg: RaceMessage): void => {
    // The first messages after a reconnect belong to the race that comes with them.
    if (this.ended || (this.offline && msg.t !== 'race')) return;
    if (msg.t === 'input') {
      if (msg.car === this.car) this.unconfirmed.delete(msg.seq);
      else this.inputGas[msg.car] = msg.gas;
      this.apply(msg);
    } else if (msg.t === 'hash') {
      this.pendingHashes.push({ tick: msg.tick, hash: msg.hash });
      this.checkHashes();
    } else if (msg.t === 'state') {
      this.sim.load(msg.state, msg.inputs, this.nextTick(this.session.serverNow()));
      this.corrections.fill(0);
      this.resyncAsked = 0;
      this.pendingHashes = this.pendingHashes.filter((h) => h.tick > msg.state.tick);
      this.loading = false;
      if (this.pointers.size > 0) this.setGas(true);
    } else if (msg.t === 'race') {
      this.rejoin(msg);
    } else {
      this.setTiming(msg);
    }
  };

  /** A pause or its end. When the message comes late, the race goes back to the tick of the pause. */
  private setTiming(timing: RaceTiming): void {
    this.timing = { startAt: timing.startAt, from: timing.from, stopAt: timing.stopAt };
    const stand = timing.stopAt ?? timing.from;
    if (!this.loading && this.sim.tick > stand) this.goBack(stand);
  }

  /** The race is at an earlier tick than this device. */
  private goBack(tick: number): void {
    if (this.lastInputTick > tick) this.lastInputTick = tick;
    const before = this.distances();
    if (this.sim.rewindTo(tick) === 'resync') this.askResync();
    else this.smooth(before);
  }

  /** Back after a lost connection: forget the own inputs, because the server does not know which ones it has. */
  private rejoin(setup: RaceSetup): void {
    this.offline = false;
    this.loading = true;
    this.gas = false;
    if (this.car >= 0) this.inputGas[this.car] = false;
    this.lastInputTick = 0;
    this.unconfirmed.clear();
    this.sim.inputs.clear();
    this.setTiming(setup);
  }

  /** Without a connection the race stands on this device. The others wait too (KONZEPT.md, section 3.7). */
  private checkConnection(): void {
    if (this.offline || this.ended || this.session.state.status === 'open') return;
    this.offline = true;
    this.timing = pauseTiming(this.timing, this.nextTick(this.session.serverNow()));
  }

  /**
   * The server ended the race. The cars roll out on this device only, with the
   * gas off. Nothing goes to the server any more. The light wave of the winner
   * goes over all devices (KONZEPT.md, section 8.3).
   */
  end(result: ResultMessage | null): void {
    if (this.ended) return;
    this.ended = true;
    // The race can end in a pause.
    if (this.timing.stopAt !== null) this.timing = resumeTiming(this.timing, this.session.serverNow());
    this.sound.raceEnd();
    const tick = this.sim.tick + 1;
    this.sim.state.cars.forEach((_, car) => {
      this.sim.apply({ car, tick, gas: false, seq: -1 - car, n: Number.MAX_SAFE_INTEGER });
    });
    if (result) this.startWave(result);
  }

  /** The wave starts where the winner crossed the finish line. All devices know this place without the state of the race. */
  private startWave(result: ResultMessage): void {
    const winner = result.rows.find((r) => r.place === 1);
    const lane = this.ctx.lanes[winner ? this.setup.cars.indexOf(winner.player) : -1];
    if (!winner || !lane) return;
    this.renderer.startWave(winWave(this.geo.lanePose(lane, 0), this.setup.tiles, result.endedAt), winner.color, this.calm);
  }

  /** Apply an input. Other cars that move by the rollback get a short visual correction. */
  private apply(change: InputChange): void {
    const before = this.distances();
    const rollbacks = this.sim.rollbacks;
    if (this.sim.apply(change) === 'resync') {
      this.askResync();
      return;
    }
    if (this.sim.rollbacks === rollbacks) return;
    this.rollbackWindow.count++;
    this.smooth(before, this.car);
  }

  /** Distance of each car, NaN for a car that is off the track. */
  private distances(): number[] {
    return this.sim.state.cars.map((c) => (c.crashTicksLeft === 0 ? distance(this.ctx, c) : Number.NaN));
  }

  /** The cars moved from the distances before: show it as a short correction and not as a jump. */
  private smooth(before: readonly number[], except = -1): void {
    this.sim.state.cars.forEach((c, i) => {
      if (i === except || c.crashTicksLeft > 0) return;
      const diff = (before[i] as number) - distance(this.ctx, c);
      if (Math.abs(diff) < MAX_CORRECTION_MM) this.corrections[i] = (this.corrections[i] ?? 0) + diff;
    });
  }

  /** Compare the own state with the hash of the server (KONZEPT.md, section 3.4). */
  private checkHashes(): void {
    const left: { tick: number; hash: string }[] = [];
    // An own input that the server has not confirmed yet can still move. Until then, the state after it is not final.
    let open = Infinity;
    for (const tick of this.unconfirmed.values()) if (tick < open) open = tick;
    for (const h of this.pendingHashes) {
      if (h.tick > this.sim.tick || h.tick >= open) {
        left.push(h);
        continue;
      }
      const own = this.sim.hashAt(h.tick);
      if (own === null) continue;
      if (own === h.hash) {
        this.stats.hashOk++;
      } else {
        this.stats.hashBad++;
        this.askResync();
      }
    }
    this.pendingHashes = left.filter((h) => h.tick > this.sim.tick - HISTORY_TICKS);
  }

  private askResync(): void {
    const now = performance.now();
    if (now - this.resyncAsked < 1000) return;
    this.resyncAsked = now;
    this.stats.resyncs++;
    this.session.send({ t: 'resync' });
  }

  // ------------------------------------------------------------------ loop

  private frame(deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.1);
    this.time += dt;
    this.checkConnection();
    const now = this.session.serverNow();
    const stands = raceStands(this.timing, now);
    let alpha = 0;
    if (!this.loading) {
      // One tick ahead, to interpolate between the last two ticks.
      const target = this.nextTick(now);
      // The measured clock went back a lot, for example after a reload in the race.
      if (this.sim.tick > target + MAX_AHEAD_TICKS) this.goBack(target);
      this.handleEvents(this.sim.advanceTo(target));
      alpha = this.sim.tick === target ? raceTick(this.timing, now) - (target - 1) : 0;
      this.checkHashes();
    }
    this.warnSlip();

    const decay = Math.exp(-CORRECTION_DECAY * dt);
    const prev = this.sim.saved(this.sim.tick - 1);
    const visuals = this.sim.state.cars.map((c, i) => {
      const now = distance(this.ctx, c);
      const p = prev?.cars[i];
      const before = p ? distance(this.ctx, p) : now;
      let d = c.crashTicksLeft === 0 && Math.abs(now - before) < 50 ? before + (now - before) * alpha : now;
      this.corrections[i] = (this.corrections[i] ?? 0) * decay;
      if (Math.abs(this.corrections[i] as number) < 0.05) this.corrections[i] = 0;
      d += this.corrections[i] as number;
      return this.presenter.visual(c, i, d, alpha);
    });
    this.renderer.setStart(this.startIn(now));
    // Before the start the gliders stand, and gas revs the drive (KONZEPT.md, section 8.6). In a pause they are silent.
    const beforeStart = stands && this.sim.tick === 0;
    this.sound.frame(
      this.time,
      this.sim.state.cars.map((car, i) =>
        stands && !beforeStart
          ? null
          : {
              car,
              lane: this.ctx.lanes[car.lane] as Lane,
              maxSpeed: topSpeed(this.ctx),
              presence: this.presence((visuals[i] as CarVisual).pose),
              rev: beforeStart && this.inputGas[i] === true,
            },
      ),
      this.timing.stopAt === null ? raceCountdown(this.timing, now) : null,
    );
    this.renderer.setLabels(this.finishLabels());
    this.renderer.render(visuals, this.time, dt, now);
    this.updatePlacement();
    this.updateStats();
    this.onHud?.(this.hud(now));
  }

  /** Seconds until the start, negative after it. null in a pause and when the sign for the start line is over. */
  private startIn(now: number): number | null {
    if (this.timing.from > 0 || this.timing.stopAt !== null) return null;
    const s = (this.timing.startAt - now) / 1000;
    return s > -OPEN_S ? s : null;
  }

  /** Place and name of each car in the finish, in the order of the finish ticks. */
  private finishLabels(): (string | null)[] {
    const cars = this.sim.state.cars;
    const done = cars
      .map((c, i) => ({ i, tick: c.lapStartTick, in: c.laps >= this.setup.laps }))
      .filter((c) => c.in)
      .sort((a, b) => a.tick - b.tick || a.i - b.i);
    const out: (string | null)[] = cars.map(() => null);
    done.forEach((c, k) => {
      const name = this.session.state.lobby?.players.find((p) => p.id === this.setup.cars[c.i])?.name ?? '';
      out[c.i] = `${k + 1}. ${name}`.trim();
    });
    return out;
  }

  /** The next full tick at a server time, or the tick where the race stands. */
  private nextTick(now: number): number {
    const tick = raceTick(this.timing, now);
    return raceStands(this.timing, now) ? tick : Math.min(Math.floor(tick) + 1, this.timing.stopAt ?? Infinity);
  }

  /**
   * Volume of a point on this device. Only a device with a tile plays the
   * gliders; a device that shows the whole track plays only the start lights and FINISH.
   */
  private presence(p: { x: number; y: number } | null): number {
    return this.tile && p ? presenceAt(p.x, p.y, this.tile) : 0;
  }

  /** Volume of an event on this device. A crash sounds where the glider leaves the track and where it hits the ground. */
  private eventPresence(e: SimEvent): number {
    const car = this.sim.state.cars[e.car];
    if (!car) return 0;
    const lane = this.ctx.lanes[car.lane] as Lane;
    if (e.type === 'crash') {
      return Math.max(this.presence(this.geo.lanePose(lane, e.s)), this.presence(this.presenter.impactPoint(lane, e.s, e.v)));
    }
    return this.presence(this.geo.lanePose(lane, e.type === 'respawn' ? e.s : car.s));
  }

  private handleEvents(events: SimEvent[]): void {
    this.sound.events(events, (e) => this.eventPresence(e), this.sim.state.cars, topSpeed(this.ctx));
    for (const e of events) {
      if (e.type === 'crash') {
        this.presenter.crashed(e.car);
        if (e.car === this.car) vibrate(60);
      } else if (e.type === 'lap' && e.car === this.car) {
        this.flash = { text: formatTime(e.lapTicks / TICK_RATE), best: e.best, until: this.time + 1.6 };
      }
    }
  }

  /** Short vibration when the own car starts to slip. Android only. */
  private warnSlip(): void {
    const car = this.sim.state.cars[this.car];
    if (!car) return;
    if (!this.slipWarned && car.slip >= SLIP_WARN && car.crashTicksLeft === 0) {
      this.slipWarned = true;
      vibrate(25);
    } else if (this.slipWarned && car.slip < SLIP_WARN * 0.6) {
      this.slipWarned = false;
    }
  }

  private updateStats(): void {
    const s = this.stats;
    s.fps = Math.round(this.renderer.app.ticker.FPS);
    s.tick = this.sim.tick;
    s.offset = this.session.clock.offset;
    s.rtt = this.session.clock.rtt;
    if (this.time - this.rollbackWindow.at >= 1) {
      s.rollbacksPerSec = this.rollbackWindow.count / (this.time - this.rollbackWindow.at);
      this.rollbackWindow = { at: this.time, count: 0 };
    }
  }

  private hud(now: number): NetHudState {
    const car = this.sim.state.cars[this.car];
    const flash = this.flash && this.flash.until > this.time ? { text: this.flash.text, best: this.flash.best } : null;
    const me = this.session.state.lobby?.players.find((p) => p.id === this.setup.cars[this.car]);
    const colorIndex = me?.color ?? 0;
    const cars = this.sim.state.cars;
    // On a smaller track the gliders are smaller and slower by the zoom. The km/h stay the same (KONZEPT.md, section 7.6).
    const zoom = trackScale(this.ctx.track);
    const places = racePlaces(
      cars.map((c) => ({ laps: c.laps, lapStartTick: c.lapStartTick, distance: distance(this.ctx, c) })),
      this.setup.laps,
    );
    return {
      countdown: raceCountdown(this.timing, now),
      beforeStart: this.timing.from === 0,
      car: this.car,
      color: playerColor(colorIndex),
      colorName: playerColorName(colorIndex),
      name: me?.name ?? '',
      laps: car?.laps ?? 0,
      totalLaps: this.setup.laps,
      // In the finish the time of the last lap stays.
      lapTime: car ? (car.laps >= this.setup.laps ? car.lastLapTicks : Math.max(0, this.sim.tick - car.lapStartTick)) / TICK_RATE : 0,
      place: places[this.car] ?? 0,
      placeCount: cars.length,
      kmh: car ? kmh(car.v / zoom) : 0,
      kmhTop: car ? kmh(carMaxSpeed(this.ctx, this.car, { ...car, damaged: false }) / zoom) : 0,
      kmhLimit: car ? kmh(carMaxSpeed(this.ctx, this.car, car) / zoom) : 0,
      crashes: car?.crashes ?? 0,
      slip: car?.slip ?? 0,
      shield: car?.shield ?? 0,
      shieldMax: this.ctx.gliders?.[this.car]?.shield ?? 0,
      damaged: car?.damaged ?? false,
      cleanLaps: car?.cleanLaps ?? 0,
      repairLaps: this.ctx.params.repairLaps,
      finished: car ? car.laps >= this.setup.laps : false,
      flash,
      placement: this.placement,
      keepClear: this.keepClear,
      stats: { ...this.stats },
    };
  }

  /** Copy of the current state, for tests in the browser console. */
  snapshot(): WorldState {
    return structuredClone(this.sim.state);
  }
}
