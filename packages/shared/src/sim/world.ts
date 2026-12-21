/**
 * Deterministic one-dimensional slot-car simulation (KONZEPT.md, section 4).
 *
 * Rules for this folder (KONZEPT.md, section 3.5):
 *   - Only + - * / and Math.sqrt. No Math.sin, Math.cos, Math.pow, Math.random,
 *     no clock. A test checks this.
 *   - Fixed tick (TICK_RATE). The same inputs give the same state on every engine.
 */
import type { Lane } from '../track/lane.ts';
import { buildLanes, segmentIndexAt, swapCurve } from '../track/lane.ts';
import { trackScale, type TrackDef } from '../track/track.ts';
import { STANDARD_WEIGHT, type GliderStats } from './gliders.ts';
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
  /** Shield points left (KONZEPT.md, section 8.9). 0 when the glider properties are off. */
  shield: number;
  /** True after a crash with an empty shield: less top speed and grip until the repair. */
  damaged: boolean;
  /** Laps without a crash since the glider was damaged. */
  cleanLaps: number;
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
  /**
   * Properties of the glider of each car (KONZEPT.md, section 8.9). null = the
   * properties are off: all cars have the physics values and no shield.
   * Can change between ticks (tuning in the debug mode).
   */
  gliders: GliderStats[] | null;
}

/** Deceleration of a car after the finish, in mm/s² at zoom 1. From full speed it stops in about 6 cm. */
export const FINISH_BRAKE = 15000;

export type SimEvent =
  | { type: 'lap'; car: number; lapTicks: number; best: boolean }
  | { type: 'crash'; car: number; s: number; v: number; collision?: boolean }
  | { type: 'respawn'; car: number; s: number };

export function createContext(
  track: TrackDef,
  laneCount: number,
  params: PhysicsParams = { ...DEFAULT_PARAMS },
  finishLaps = 0,
  gliders: GliderStats[] | null = null,
): SimContext {
  return { track, lanes: buildLanes(track, laneCount), params, finishLaps, gliders };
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
      shield: ctx.gliders?.[lane.index]?.shield ?? 0,
      damaged: false,
      cleanLaps: 0,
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
  const zoom = trackScale(ctx.track);
  const events: SimEvent[] = [];
  state.tick += 1;

  for (let i = 0; i < state.cars.length; i++) {
    const car = state.cars[i] as CarState;
    const lane = ctx.lanes[car.lane] as Lane;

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
      car.v -= FINISH_BRAKE * zoom * DT;
      if (car.v < 0) car.v = 0;
      car.s += car.v * DT;
      continue;
    }

    const on = gas[i] === true;
    car.gas = on;

    // Motor model (KONZEPT.md, section 4.1), with the weight and the top speed of the glider (section 8.9).
    const weight = carWeightFactor(ctx, i);
    const a = on
      ? p.motorAccel * zoom * weight * (1 - car.v / carMaxSpeed(ctx, i, car)) - p.rollDrag * car.v
      : -p.brakeDrag * weight * car.v - p.rollDrag * car.v;
    car.v += a * DT;
    if (car.v < 0) car.v = 0;

    car.s += car.v * DT;
    if (car.s >= lane.length) {
      car.s -= lane.length;
      car.laps += 1;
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
      lapShield(ctx, i, car);
      car.lapCrashes = 0;
      events.push({ type: 'lap', car: i, lapTicks, best });
    }

    // Lateral acceleration and slip meter (KONZEPT.md, section 4.2).
    const seg = segmentIndexAt(lane, car.s);
    const k = lane.curvature[seg] as number;
    const kAbs = k < 0 ? -k : k;
    const lateral = car.v * car.v * kAbs;
    const balance = laneBalanceFactor(p, lane, seg);
    car.load = lateral / (carGrip(p, car.assist, carBaseGrip(ctx, i, car), zoom) * balance * (lane.grip[seg] as number));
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
      hitShield(ctx, i, car);
      car.crashS = car.s;
      car.crashV = car.v;
      car.v = 0;
      car.crashTicksLeft = crashTicks(p);
      events.push({ type: 'crash', car: i, s: car.s, v: car.crashV });
    }
  }
  collide(ctx, state, events);
  return events;
}

/** Size of a car for a collision in a lane crossing, in mm at zoom 1 (KONZEPT.md, section 8.8). */
export const CAR_LENGTH_MM = 10;
export const CAR_WIDTH_MM = 5;

/**
 * Collisions in the lane crossings (KONZEPT.md, section 7.5): when two cars
 * touch each other in the same crossing, both leave the track. They come back
 * just after the crossing. All pairs are found first, then the crashes are
 * applied, so the order of the cars does not change the result.
 */
function collide(ctx: SimContext, state: WorldState, events: SimEvent[]): void {
  const zoom = trackScale(ctx.track);
  const carLength = CAR_LENGTH_MM * zoom;
  const carWidth = CAR_WIDTH_MM * zoom;
  const xHit = X_HIT_MM * zoom;
  const places: ({ zone: number; u: number; o: number; after: number } | null)[] = state.cars.map((car) =>
    crossingPlace(ctx, car),
  );
  const hit: boolean[] = state.cars.map(() => false);
  for (let i = 0; i < places.length; i++) {
    const a = places[i];
    if (!a) continue;
    for (let j = i + 1; j < places.length; j++) {
      const b = places[j];
      if (!b || b.zone !== a.zone) continue;
      const du = a.u - b.u;
      const dO = a.o - b.o;
      if ((du < 0 ? -du : du) < carLength && (dO < 0 ? -dO : dO) < carWidth) {
        hit[i] = true;
        hit[j] = true;
      }
    }
  }
  // The X of a figure eight: two cars on the two diagonals that come too near (KONZEPT.md, section 7.5).
  const xPlaces = state.cars.map((car) => xPlace(ctx, car));
  for (let i = 0; i < xPlaces.length; i++) {
    const a = xPlaces[i];
    if (!a) continue;
    for (let j = i + 1; j < xPlaces.length; j++) {
      const b = xPlaces[j];
      if (!b || b.pass === a.pass) continue;
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      if (dx * dx + dy * dy < xHit * xHit) {
        hit[i] = true;
        hit[j] = true;
      }
    }
  }
  const p = ctx.params;
  hit.forEach((h, i) => {
    if (!h) return;
    const car = state.cars[i] as CarState;
    const place = (places[i] ?? xPlaces[i]) as { after: number };
    car.crashes += 1;
    car.lapCrashes += 1;
    hitShield(ctx, i, car);
    car.crashS = place.after;
    car.crashV = car.v;
    car.slip = 0;
    car.load = 0;
    car.crashTicksLeft = crashTicks(p);
    events.push({ type: 'crash', car: i, s: car.s, v: car.crashV, collision: true });
    car.v = 0;
  });
}

/** Two cars on the two diagonals of an X hit each other when their centers are nearer than this, in mm at zoom 1. */
export const X_HIT_MM = 7;

/**
 * Place of a car on a diagonal of the X of a figure eight, in the frame of
 * diagonal a: x along it from the crossing point, y to the left. The
 * lane position just after the diagonal is where the car comes back. null on
 * a bridge, outside the diagonals, while the car is off the track, and after
 * the finish.
 */
function xPlace(ctx: SimContext, car: CarState): { pass: number; x: number; y: number; after: number } | null {
  const crossing = ctx.track.crossing;
  if (!crossing || crossing.bridge) return null;
  if (car.crashTicksLeft > 0) return null;
  if (ctx.finishLaps > 0 && car.laps >= ctx.finishLaps) return null;
  const lane = ctx.lanes[car.lane] as Lane;
  const seg = segmentIndexAt(lane, car.s);
  if (seg !== crossing.a && seg !== crossing.b) return null;
  const length = lane.segLength[seg] as number;
  // Distance from the crossing point in the middle of the diagonal, and the side offset of the lane.
  const u = car.s - (lane.segStart[seg] as number) - length / 2;
  const o = lane.segOffset[seg] as number;
  let after = (lane.segStart[seg] as number) + length;
  if (after >= lane.length) after -= lane.length;
  if (seg === crossing.a) return { pass: 0, x: u, y: o, after };
  // Diagonal b runs in direction (cos, sin) in the frame of a. Its left side is (-sin, cos).
  return { pass: 1, x: u * crossing.cos - o * crossing.sin, y: u * crossing.sin + o * crossing.cos, after };
}

/**
 * Place of a car in a lane crossing: zone index, centerline distance u, lateral
 * offset o, and the lane position just after the zone. null outside the
 * crossings, while the car is off the track, and after the finish.
 */
function crossingPlace(ctx: SimContext, car: CarState): { zone: number; u: number; o: number; after: number } | null {
  if (car.crashTicksLeft > 0) return null;
  if (ctx.finishLaps > 0 && car.laps >= ctx.finishLaps) return null;
  const lane = ctx.lanes[car.lane] as Lane;
  if (lane.swaps.length === 0) return null;
  const seg = segmentIndexAt(lane, car.s);
  let side = lane.offset;
  for (let z = 0; z < lane.swaps.length; z++) {
    const zone = lane.swaps[z] as (typeof lane.swaps)[number];
    if (seg > zone.to) {
      side = -side;
      continue;
    }
    if (seg < zone.from) return null;
    const segLength = lane.segLength[seg] as number;
    const centerLength = (ctx.track.segments[seg] as { length: number }).length;
    const u = (lane.centerStart[seg] as number) + ((car.s - (lane.segStart[seg] as number)) * centerLength) / segLength;
    const t = (u - zone.startU) / zone.length;
    const o = side - 2 * side * swapCurve(t);
    let after = (lane.segStart[zone.to] as number) + (lane.segLength[zone.to] as number);
    if (after >= lane.length) after -= lane.length;
    return { zone: z, u, o, after };
  }
  return null;
}

/**
 * Grip limit on segment seg of a lane. With laneBalance = 1 the grip grows by
 * the same factor as the lane curvature, so v² · κ / grip is the same on all
 * lanes and all lanes have the same curve speed (KONZEPT.md, section 4.4).
 * The slip meter fills faster by the same factor. A banked curve multiplies
 * the grip by its factor (KONZEPT.md, section 7.5). base is the grip of the
 * glider (carBaseGrip). zoom is the zoom of the track (trackScale).
 */
export function laneGrip(p: PhysicsParams, lane: Lane, seg: number, assist = 0, base = p.grip, zoom = 1): number {
  return carGrip(p, assist, base, zoom) * laneBalanceFactor(p, lane, seg) * (lane.grip[seg] as number);
}

/**
 * Grip limit of a car on the centerline, with its driving aid. base is the grip
 * of the glider (carBaseGrip), zoom the zoom of the track (trackScale).
 */
export function carGrip(p: PhysicsParams, assist: number, base = p.grip, zoom = 1): number {
  return base + assist * p.assistMax * zoom;
}

/**
 * Top speed of the physics on the track of ctx, in mm/s (PhysicsParams.maxSpeed
 * times the zoom of the track). For the sound and the displays.
 */
export function topSpeed(ctx: SimContext): number {
  return ctx.params.maxSpeed * trackScale(ctx.track);
}

/**
 * Factor for the motor force and the motor brake of car i: STANDARD_WEIGHT / weight
 * (KONZEPT.md, section 8.9). A light glider accelerates and brakes faster. 1 when
 * the glider properties are off.
 */
export function carWeightFactor(ctx: SimContext, i: number): number {
  const g = ctx.gliders?.[i];
  return g ? STANDARD_WEIGHT / g.weight : 1;
}

/**
 * Top speed of car i in mm/s, with its glider, its damage and the zoom of the
 * track (KONZEPT.md, sections 7.6 and 8.9).
 */
export function carMaxSpeed(ctx: SimContext, i: number, car: CarState): number {
  const p = ctx.params;
  const g = ctx.gliders?.[i];
  const zoom = trackScale(ctx.track);
  if (!g) return p.maxSpeed * zoom;
  const top = (p.maxSpeed * zoom * g.maxSpeed) / DEFAULT_PARAMS.maxSpeed;
  return car.damaged ? top * p.damageSpeed : top;
}

/**
 * Grip limit of car i on the centerline without the driving aid, with its
 * glider, its damage and the zoom of the track.
 */
export function carBaseGrip(ctx: SimContext, i: number, car: CarState): number {
  const p = ctx.params;
  const g = ctx.gliders?.[i];
  const zoom = trackScale(ctx.track);
  if (!g) return p.grip * zoom;
  const grip = (p.grip * zoom * g.grip) / DEFAULT_PARAMS.grip;
  return car.damaged ? grip * p.damageGrip : grip;
}

/**
 * A crash or a collision costs one shield point (KONZEPT.md, section 8.9). A
 * crash with an empty shield damages the glider. A crash of a damaged glider
 * starts the count of the laps for the repair again.
 */
function hitShield(ctx: SimContext, i: number, car: CarState): void {
  if (!ctx.gliders?.[i]) return;
  if (car.shield > 0) {
    car.shield -= 1;
  } else {
    car.damaged = true;
    car.cleanLaps = 0;
  }
}

/**
 * End of a lap: a lap without a crash gives one shield point back, up to the
 * shield of the glider. A damaged glider is repaired after repairLaps laps
 * without a crash, and then has a full shield.
 */
function lapShield(ctx: SimContext, i: number, car: CarState): void {
  const g = ctx.gliders?.[i];
  if (!g || car.lapCrashes > 0) return;
  if (car.damaged) {
    car.cleanLaps += 1;
    if (car.cleanLaps >= ctx.params.repairLaps) {
      car.damaged = false;
      car.cleanLaps = 0;
      car.shield = g.shield;
    }
  } else if (car.shield < g.shield) {
    car.shield += 1;
  }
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
