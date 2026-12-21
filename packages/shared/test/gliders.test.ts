import { describe, expect, it } from 'vitest';
import {
  carBaseGrip,
  carGrip,
  carMaxSpeed,
  cloneWorld,
  createContext,
  createWorld,
  DEFAULT_PARAMS,
  GLIDER_STATS,
  gliderStats,
  hashWorld,
  RollbackSim,
  segmentIndexAt,
  laneGrip,
  STANDARD_GLIDER,
  step,
  TEST_TRACK,
  TICK_RATE,
  VEHICLE_COUNT,
  type SimContext,
  type WorldState,
} from '../src/index.ts';

const STILETTO = 0;
const NEPTUNE = 4;
const SHURIKEN = 5;
const MOSQUITO = 6;
const ANTARES = 8;

const straight = { id: 'line', name: 'line', width: 36, segments: [{ length: 1e7, curvature: 0 }] };

/** Gas only when car i is slow enough for the curves ahead, with its own grip. */
function carefulDriver(ctx: SimContext, state: WorldState, i: number): boolean {
  const c = state.cars[i]!;
  const lane = ctx.lanes[c.lane]!;
  const p = ctx.params;
  const decel = p.brakeDrag + p.rollDrag;
  const grip = carBaseGrip(ctx, i, c);
  for (let x = 0; x <= 250; x += 5) {
    const seg = segmentIndexAt(lane, (c.s + x) % lane.length);
    const k = Math.abs(lane.curvature[seg]!);
    if (k === 0) continue;
    const allowed = Math.sqrt((0.85 * laneGrip(p, lane, seg, c.assist, grip)) / k);
    if (c.v > allowed + decel * x - 10) return false;
  }
  return true;
}

/** Full gas until car 0 leaves the track, then wait for the respawn. */
function crashOnce(ctx: SimContext, state: WorldState): void {
  const before = state.cars[0]!.crashes;
  while (state.cars[0]!.crashes === before) step(ctx, state, [true]);
  while (state.cars[0]!.crashTicksLeft > 0) step(ctx, state, [false]);
}

/** Drive carefully until car 0 completes one more lap. */
function cleanLap(ctx: SimContext, state: WorldState): void {
  const laps = state.cars[0]!.laps;
  while (state.cars[0]!.laps === laps) step(ctx, state, [carefulDriver(ctx, state, 0)]);
}

describe('glider table', () => {
  it('has the properties of each glider, and the standard glider has the default physics values', () => {
    expect(GLIDER_STATS).toHaveLength(VEHICLE_COUNT);
    expect(GLIDER_STATS[STANDARD_GLIDER]).toEqual({ weight: 100, maxSpeed: DEFAULT_PARAMS.maxSpeed, grip: DEFAULT_PARAMS.grip, shield: 3 });
    for (const g of GLIDER_STATS) {
      expect(g.shield).toBeGreaterThanOrEqual(1);
      expect(g.shield).toBeLessThanOrEqual(5);
    }
  });

  it('gives copies, and the standard glider for an unknown number', () => {
    const [a, b] = gliderStats([STILETTO, 99]);
    expect(a).toEqual(GLIDER_STATS[STILETTO]);
    expect(a).not.toBe(GLIDER_STATS[STILETTO]);
    expect(b).toEqual(GLIDER_STATS[STANDARD_GLIDER]);
  });
});

describe('glider physics', () => {
  it('moves the standard glider exactly like a car without glider properties', () => {
    const off = createContext(TEST_TRACK, 1);
    const on = createContext(TEST_TRACK, 1, { ...DEFAULT_PARAMS }, 0, gliderStats([SHURIKEN]));
    const a = createWorld(off);
    const b = createWorld(on);
    for (let t = 0; t < 30 * TICK_RATE; t++) {
      step(off, a, [carefulDriver(off, a, 0)]);
      step(on, b, [carefulDriver(on, b, 0)]);
    }
    expect(b.cars[0]!.laps).toBeGreaterThan(2);
    expect([b.cars[0]!.s, b.cars[0]!.v, b.cars[0]!.laps]).toEqual([a.cars[0]!.s, a.cars[0]!.v, a.cars[0]!.laps]);
  });

  it('lets a light glider accelerate faster than a heavy one', () => {
    const ctx = createContext(straight, 2, { ...DEFAULT_PARAMS }, 0, gliderStats([MOSQUITO, NEPTUNE]));
    const state = createWorld(ctx);
    for (let t = 0; t < TICK_RATE / 10; t++) step(ctx, state, [true, true]);
    const [mosquito, neptune] = state.cars;
    // Weight 75 against 135: at the start the motor force is 1.8 times as high.
    expect(mosquito!.v).toBeGreaterThan(neptune!.v * 1.6);
  });

  it('brakes a light glider faster than a heavy one', () => {
    const ctx = createContext(straight, 2, { ...DEFAULT_PARAMS }, 0, gliderStats([MOSQUITO, NEPTUNE]));
    const state = createWorld(ctx);
    state.cars.forEach((c) => (c.v = 300));
    for (let t = 0; t < TICK_RATE / 4; t++) step(ctx, state, [false, false]);
    expect(state.cars[0]!.v).toBeLessThan(state.cars[1]!.v);
  });

  it('gives each glider its own top speed, scaled with the physics value', () => {
    const ctx = createContext(straight, 2, { ...DEFAULT_PARAMS }, 0, gliderStats([STILETTO, ANTARES]));
    const state = createWorld(ctx);
    expect(carMaxSpeed(ctx, 0, state.cars[0]!)).toBe(372);
    expect(carMaxSpeed(ctx, 1, state.cars[1]!)).toBe(316);
    let max = 0;
    for (let t = 0; t < 20 * TICK_RATE; t++) {
      step(ctx, state, [true, true]);
      max = Math.max(max, state.cars[0]!.v);
    }
    expect(max).toBeGreaterThan(DEFAULT_PARAMS.maxSpeed);
    expect(max).toBeLessThan(372);
    expect(state.cars[1]!.v).toBeLessThan(316);
    ctx.params.maxSpeed = 680;
    expect(carMaxSpeed(ctx, 0, state.cars[0]!)).toBe(744);
  });

  it('gives each glider its own grip, scaled with the physics value', () => {
    const ctx = createContext(TEST_TRACK, 2, { ...DEFAULT_PARAMS }, 0, gliderStats([STILETTO, ANTARES]));
    const state = createWorld(ctx);
    expect(carBaseGrip(ctx, 0, state.cars[0]!)).toBe(1236);
    expect(carBaseGrip(ctx, 1, state.cars[1]!)).toBe(1364);
    ctx.params.grip = 2600;
    expect(carBaseGrip(ctx, 1, state.cars[1]!)).toBe(2728);
    // The driving aid comes on top of the grip of the glider.
    expect(carGrip(ctx.params, 0.5, 1236)).toBe(1236 + 0.5 * ctx.params.assistMax);
  });

  it('gives the glider with less grip more lateral load in the same curve', () => {
    // Two gliders that differ only in the grip.
    const ctx = createContext(TEST_TRACK, 1, { ...DEFAULT_PARAMS }, 0, [{ ...GLIDER_STATS[SHURIKEN]!, grip: 1236 }]);
    const grippy = createContext(TEST_TRACK, 1, { ...DEFAULT_PARAMS }, 0, [{ ...GLIDER_STATS[SHURIKEN]!, grip: 1364 }]);
    // The same lane and the same speed in a curve.
    const lane = ctx.lanes[0]!;
    const seg = lane.curvature.findIndex((k, i) => Math.abs(k) > 0 && lane.grip[i] === 1);
    const at = (c: SimContext) => {
      const state = createWorld(c);
      state.cars[0]!.s = lane.segStart[seg]! + 1;
      state.cars[0]!.v = 200;
      step(c, state, [false]);
      return state.cars[0]!.load;
    };
    expect(at(ctx) / at(grippy)).toBeCloseTo(1364 / 1236, 6);
  });
});

describe('shield', () => {
  it('starts with the shield of the glider, and with no shield when the properties are off', () => {
    expect(createWorld(createContext(TEST_TRACK, 2, { ...DEFAULT_PARAMS }, 0, gliderStats([NEPTUNE, MOSQUITO]))).cars.map((c) => c.shield)).toEqual([5, 1]);
    expect(createWorld(createContext(TEST_TRACK, 2)).cars.map((c) => c.shield)).toEqual([0, 0]);
  });

  it('loses one point for each crash and gets damaged at a crash with an empty shield', () => {
    const ctx = createContext(TEST_TRACK, 1, { ...DEFAULT_PARAMS }, 0, gliderStats([STILETTO]));
    const state = createWorld(ctx);
    const car = state.cars[0]!;
    crashOnce(ctx, state);
    expect([car.shield, car.damaged]).toEqual([1, false]);
    crashOnce(ctx, state);
    expect([car.shield, car.damaged]).toEqual([0, false]);
    crashOnce(ctx, state);
    expect([car.shield, car.damaged]).toEqual([0, true]);
    // A damaged glider has 10 % less top speed and grip.
    expect(carMaxSpeed(ctx, 0, car)).toBeCloseTo(372 * 0.9, 9);
    expect(carBaseGrip(ctx, 0, car)).toBeCloseTo(1236 * 0.9, 9);
  });

  it('gets one point back for each lap without a crash, up to the shield of the glider', () => {
    const ctx = createContext(TEST_TRACK, 1, { ...DEFAULT_PARAMS }, 0, gliderStats([STILETTO]));
    const state = createWorld(ctx);
    const car = state.cars[0]!;
    crashOnce(ctx, state);
    crashOnce(ctx, state);
    expect(car.shield).toBe(0);
    // The lap with the crashes gives nothing back.
    cleanLap(ctx, state);
    expect(car.shield).toBe(0);
    cleanLap(ctx, state);
    expect(car.shield).toBe(1);
    cleanLap(ctx, state);
    cleanLap(ctx, state);
    expect(car.shield).toBe(2);
  });

  it('repairs a damaged glider after two laps without a crash, with a full shield', () => {
    const ctx = createContext(TEST_TRACK, 1, { ...DEFAULT_PARAMS }, 0, gliderStats([MOSQUITO]));
    const state = createWorld(ctx);
    const car = state.cars[0]!;
    crashOnce(ctx, state);
    crashOnce(ctx, state);
    expect(car.damaged).toBe(true);
    cleanLap(ctx, state); // the lap with the crashes
    expect([car.damaged, car.cleanLaps]).toEqual([true, 0]);
    cleanLap(ctx, state);
    expect([car.damaged, car.cleanLaps]).toEqual([true, 1]);
    cleanLap(ctx, state);
    expect([car.damaged, car.cleanLaps, car.shield]).toEqual([false, 0, 1]);
    expect(carMaxSpeed(ctx, 0, car)).toBe(340);
  });

  it('starts the count for the repair again after a crash of a damaged glider', () => {
    const ctx = createContext(TEST_TRACK, 1, { ...DEFAULT_PARAMS }, 0, gliderStats([MOSQUITO]));
    const state = createWorld(ctx);
    const car = state.cars[0]!;
    crashOnce(ctx, state);
    crashOnce(ctx, state);
    cleanLap(ctx, state);
    cleanLap(ctx, state);
    expect(car.cleanLaps).toBe(1);
    crashOnce(ctx, state);
    expect([car.damaged, car.cleanLaps, car.shield]).toEqual([true, 0, 0]);
  });

  it('costs a shield point for a collision in the X of a figure eight', () => {
    const track = {
      id: 'x',
      name: 'x',
      width: 36,
      segments: [
        { length: 100, curvature: 0 },
        { length: 100, curvature: 0 },
      ],
      crossing: { a: 0, b: 1, cos: 0, sin: 1, bridge: false },
    };
    const ctx = createContext(track, 2, { ...DEFAULT_PARAMS }, 0, gliderStats([NEPTUNE, MOSQUITO]));
    const state = createWorld(ctx);
    const [la, lb] = ctx.lanes;
    // Car 0 on diagonal a and car 1 on diagonal b, both at the crossing point.
    state.cars[0]!.s = la!.segStart[0]! + la!.segLength[0]! / 2 - lb!.offset;
    state.cars[1]!.s = lb!.segStart[1]! + lb!.segLength[1]! / 2 + la!.offset;
    const events = step(ctx, state, [false, false]);
    expect(events.filter((e) => e.type === 'crash' && e.collision)).toHaveLength(2);
    expect(state.cars.map((c) => [c.shield, c.damaged])).toEqual([
      [4, false],
      [0, false],
    ]);
  });

  it('never damages a glider when the properties are off', () => {
    const ctx = createContext(TEST_TRACK, 1);
    const state = createWorld(ctx);
    for (let n = 0; n < 4; n++) crashOnce(ctx, state);
    expect([state.cars[0]!.shield, state.cars[0]!.damaged]).toEqual([0, false]);
  });
});

describe('determinism with glider properties', () => {
  it('gives the same hash for the same inputs, and the same result after a restore', () => {
    const ctx = createContext(TEST_TRACK, 3, { ...DEFAULT_PARAMS }, 0, gliderStats([STILETTO, MOSQUITO, ANTARES]));
    const inputs: boolean[][] = [];
    let x = 7;
    const rnd = () => {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      return x / 0x100000000;
    };
    for (let t = 0; t < 3000; t++) inputs.push([rnd() < 0.7, rnd() < 0.9, rnd() < 0.6]);

    const straightRun = createWorld(ctx);
    for (const input of inputs) step(ctx, straightRun, input);
    expect(straightRun.cars.some((c) => c.damaged || c.shield < GLIDER_STATS[c.lane === 0 ? STILETTO : c.lane === 1 ? MOSQUITO : ANTARES]!.shield)).toBe(true);

    let state = createWorld(ctx);
    for (let t = 0; t < 1500; t++) step(ctx, state, inputs[t]!);
    const saved = cloneWorld(state);
    for (let t = 1500; t < 2000; t++) step(ctx, state, inputs[t]!);
    state = cloneWorld(saved);
    for (let t = 1500; t < 3000; t++) step(ctx, state, inputs[t]!);
    expect(hashWorld(state, ctx.params, ctx.gliders)).toBe(hashWorld(straightRun, ctx.params, ctx.gliders));
  });

  it('changes the hash with the shield, the damage and the glider properties', () => {
    const ctx = createContext(TEST_TRACK, 1, { ...DEFAULT_PARAMS }, 0, gliderStats([STILETTO]));
    const a = createWorld(ctx);
    const base = hashWorld(a, ctx.params, ctx.gliders);
    const b = cloneWorld(a);
    b.cars[0]!.shield = 1;
    const c = cloneWorld(a);
    c.cars[0]!.damaged = true;
    const d = cloneWorld(a);
    d.cars[0]!.cleanLaps = 1;
    expect(new Set([base, hashWorld(b, ctx.params, ctx.gliders), hashWorld(c, ctx.params, ctx.gliders), hashWorld(d, ctx.params, ctx.gliders)]).size).toBe(4);
    expect(hashWorld(a, ctx.params, gliderStats([MOSQUITO]))).not.toBe(base);
    expect(hashWorld(a, ctx.params, null)).not.toBe(base);
  });

  it('gives the rollback the glider properties of the context', () => {
    const ctx = createContext(TEST_TRACK, 2, { ...DEFAULT_PARAMS }, 0, gliderStats([STILETTO, ANTARES]));
    const sim = new RollbackSim(ctx, createWorld(ctx));
    sim.advanceTo(100);
    expect(sim.hashAt(100)).toBe(hashWorld(sim.state, ctx.params, ctx.gliders));
  });
});
