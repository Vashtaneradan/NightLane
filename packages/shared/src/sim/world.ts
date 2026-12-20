/**
 * Deterministic one-dimensional slot-car simulation (KONZEPT.md, section 4).
 *
 * Rules for this folder (KONZEPT.md, section 3.5):
 *   - Only + - * / and Math.sqrt. No Math.sin, Math.cos, Math.pow, Math.random,
 *     no clock. A test checks this.
 *   - Fixed tick (TICK_RATE). The same inputs give the same state on every engine.
 */
import type { Lane } from '../track/lane.ts';
import { buildLanes, segmentIndexAt } from '../track/lane.ts';
import type { TrackDef } from '../track/track.ts';
import { DEFAULT_PARAMS, DT, TICK_RATE, type PhysicsParams } from './params.ts';

export interface CarState {
  lane: number;
  /** Position along the own lane in mm, in [0, lane.length). */
  s: number;
  /** Speed in mm/s. */
  v: number;
  /** Slip meter, 0 to 1. At 1 the car leaves the track. */
  slip: number;
  /** Lateral acceleration divided by the grip limit, after the last tick. */
  load: number;
  /** Gas input of the last tick. */
  gas: boolean;
  /** Number of completed laps. */
  laps: number;
  /** Tick where the current lap started. */
  lapStartTick: number;
  /** Duration of the last lap in ticks, 0 = no lap yet. */
  lastLapTicks: number;
  /** Duration of the best lap in ticks, 0 = no lap yet. */
  bestLapTicks: number;
  crashes: number;
  /** Crashes in the current lap. */
  lapCrashes: number;
  /** Level of the driving aid, 0 to 1. The grip grows by assist · assistMax. */
  assist: number;
  /** Ticks until the car is back on the track. 0 = on the track. */
  crashTicksLeft: number;
  /** Lane position where the car left the track. */
  crashS: number;
  /** Speed when the car left the track. */
  crashV: number;
}

export interface WorldState {
  tick: number;
  cars: CarState[];
}

/** Static data of a race. It does not change during the race. */
export interface SimContext {
  readonly track: TrackDef;
  readonly lanes: readonly Lane[];
  /** Can change between ticks (tuning in the debug mode). */
  params: PhysicsParams;
  /**
   * Laps of the race. A car with this many laps is in the finish: it brakes
   * hard and stops on its lane just after the finish line. 0 = no end (solo mode).
   */
  readonly finishLaps: number;
}

/** Deceleration of a car after the finish, in mm/s². From full speed it stops in about 6 cm. */
export const FINISH_BRAKE = 15000;

export type SimEvent =
  | { type: 'lap'; car: number; lapTicks: number; best: boolean }
  | { type: 'crash'; car: number; s: number; v: number }
  | { type: 'respawn'; car: number; s: number };

export function createContext(
  track: TrackDef,
  laneCount: number,
  params: PhysicsParams = { ...DEFAULT_PARAMS },
  finishLaps = 0,
): SimContext {
  return { track, lanes: buildLanes(track, laneCount), params, finishLaps };
}

export function createWorld(ctx: SimContext): WorldState {
  return {
    tick: 0,
    cars: ctx.lanes.map((lane) => ({
      lane: lane.index,
      s: 0,
      v: 0,
      slip: 0,
      load: 0,
      gas: false,
      laps: 0,
      lapStartTick: 0,
      lastLapTicks: 0,
      bestLapTicks: 0,
      crashes: 0,
      lapCrashes: 0,
      assist: 0,
      crashTicksLeft: 0,
      crashS: 0,
      crashV: 0,
    })),
  };
}

export function cloneWorld(state: WorldState): WorldState {
  return { tick: state.tick, cars: state.cars.map((c) => ({ ...c })) };
}

/**
 * Advance the world by one tick. gas[i] is the input of car i for this tick.
 * Changes state in place and returns the events of this tick.
 */
export function step(ctx: SimContext, state: WorldState, gas: readonly boolean[]): SimEvent[] {
  const p = ctx.params;
  const events: SimEvent[] = [];
  state.tick += 1;

  for (let i = 0; i < state.cars.length; i++) {
    const car = state.cars[i] as CarState;
    let lane = ctx.lanes[car.lane] as Lane;

    if (car.crashTicksLeft > 0) {
      car.gas = false;
      car.crashTicksLeft -= 1;
      if (car.crashTicksLeft === 0) {
        car.s = car.crashS;
        car.v = 0;
        car.slip = 0;
        car.load = 0;
        events.push({ type: 'respawn', car: i, s: car.s });
      }
      continue;
    }

    if (ctx.finishLaps > 0 && car.laps >= ctx.finishLaps) {
      // In the finish: no more input, the car stops on its lane.
      car.gas = false;
      car.slip = 0;
      car.load = 0;
      car.v -= FINISH_BRAKE * DT;
      if (car.v < 0) car.v = 0;
      car.s += car.v * DT;
      continue;
    }

    const on = gas[i] === true;
    car.gas = on;

    // Motor model (KONZEPT.md, section 4.1).
    const a = on
      ? p.motorAccel * (1 - car.v / p.maxSpeed) - p.rollDrag * car.v
      : -p.brakeDrag * car.v - p.rollDrag * car.v;
    car.v += a * DT;
    if (car.v < 0) car.v = 0;

    car.s += car.v * DT;
    if (car.s >= lane.length) {
      car.s -= lane.length;
      car.laps += 1;
      // With a lane swap the car drives the next lap on the mirror lane (same length).
      if (lane.next !== car.lane) {
        car.lane = lane.next;
        lane = ctx.lanes[car.lane] as Lane;
      }
      const lapTicks = state.tick - car.lapStartTick;
      car.lapStartTick = state.tick;
      car.lastLapTicks = lapTicks;
      const best = car.bestLapTicks === 0 || lapTicks < car.bestLapTicks;
      if (best) car.bestLapTicks = lapTicks;
      // Driving aid: a lap without a crash removes some of the extra grip.
      if (car.lapCrashes === 0) {
        car.assist -= p.assistDown;
        if (car.assist < 0) car.assist = 0;
      }
      car.lapCrashes = 0;
      events.push({ type: 'lap', car: i, lapTicks, best });
    }

    // Lateral acceleration and slip meter (KONZEPT.md, section 4.2).
    const seg = segmentIndexAt(lane, car.s);
    const k = lane.curvature[seg] as number;
    const kAbs = k < 0 ? -k : k;
    const lateral = car.v * car.v * kAbs;
    const balance = laneBalanceFactor(p, lane, seg);
    car.load = lateral / (carGrip(p, car.assist) * balance);
    if (car.load > 1) {
      // On the inner lane the car is a shorter time in the curve. A faster fill
      // gives the same slip for the same curve on all lanes.
      car.slip += p.slipFill * balance * (car.load - 1) * DT;
    } else {
      car.slip -= p.slipDrain * DT;
      if (car.slip < 0) car.slip = 0;
    }

    if (car.slip >= 1) {
      car.slip = 1;
      car.crashes += 1;
      car.lapCrashes += 1;
      // Driving aid: each crash adds some grip, up to grip + assistMax.
      car.assist += p.assistUp;
      if (car.assist > 1) car.assist = 1;
      car.crashS = car.s;
      car.crashV = car.v;
      car.v = 0;
      car.crashTicksLeft = crashTicks(p);
      events.push({ type: 'crash', car: i, s: car.s, v: car.crashV });
    }
  }
  return events;
}

/**
 * Grip limit on segment seg of a lane. With laneBalance = 1 the grip grows by
 * the same factor as the lane curvature, so v² · κ / grip is the same on all
 * lanes and all lanes have the same curve speed (KONZEPT.md, section 4.4).
 * The slip meter fills faster by the same factor.
 */
export function laneGrip(p: PhysicsParams, lane: Lane, seg: number, assist = 0): number {
  return carGrip(p, assist) * laneBalanceFactor(p, lane, seg);
}

/** Grip limit of a car on the centerline, with its driving aid. */
export function carGrip(p: PhysicsParams, assist: number): number {
  return p.grip + assist * p.assistMax;
}

/** 1 on the centerline and on straights, lane curvature / centerline curvature with laneBalance = 1. */
function laneBalanceFactor(p: PhysicsParams, lane: Lane, seg: number): number {
  const tightness = lane.tightness[seg] as number;
  return 1 + p.laneBalance * (tightness - 1);
}

export function crashTicks(p: PhysicsParams): number {
  return Math.max(1, Math.round(p.crashTime * TICK_RATE));
}

/** Total distance driven on the own lane, in mm. */
export function distance(ctx: SimContext, car: CarState): number {
  return car.laps * (ctx.lanes[car.lane] as Lane).length + car.s;
}
