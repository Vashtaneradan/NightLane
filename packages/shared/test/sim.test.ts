import { describe, expect, it } from 'vitest';
import {
  cloneWorld,
  createContext,
  createWorld,
  crashTicks,
  carGrip,
  DEFAULT_PARAMS,
  FALSE_START_TICKS,
  FINISH_BRAKE,
  laneGrip,
  segmentIndexAt,
  hashWorld,
  step,
  TEST_TRACK,
  TICK_RATE,
  type SimContext,
  type SimEvent,
  type WorldState,
} from '../src/index.ts';

function run(ctx: SimContext, state: WorldState, ticks: number, gas: (tick: number, car: number) => boolean): SimEvent[] {
  const events: SimEvent[] = [];
  for (let t = 0; t < ticks; t++) {
    const inputs = state.cars.map((_, i) => gas(state.tick, i));
    events.push(...step(ctx, state, inputs));
  }
  return events;
}

/** Small pseudo-random generator, only for test inputs. */
function lcg(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 0x100000000;
  };
}

/** Gas only when the car is slow enough for the curves ahead. */
function carefulDriver(ctx: SimContext, state: WorldState, car: number): boolean {
  const c = state.cars[car]!;
  const lane = ctx.lanes[c.lane]!;
  const p = ctx.params;
  const decel = p.brakeDrag + p.rollDrag;
  for (let x = 0; x <= 250; x += 5) {
    const seg = segmentIndexAt(lane, (c.s + x) % lane.length);
    const k = Math.abs(lane.curvature[seg]!);
    if (k === 0) continue;
    const allowed = Math.sqrt((0.85 * laneGrip(p, lane, seg)) / k);
    // With gas off the car loses about decel · v · dt per tick, so it can lose decel · x over x mm.
    if (c.v > allowed + decel * x - 10) return false;
  }
  return true;
}

describe('motor model', () => {
  it('gets close to top speed on a long straight and never goes over it', () => {
    const ctx = createContext({ id: 'line', name: 'line', width: 36, segments: [{ length: 1e7, curvature: 0 }] }, 1);
    const state = createWorld(ctx);
    let max = 0;
    for (let t = 0; t < 10 * TICK_RATE; t++) {
      step(ctx, state, [true]);
      max = Math.max(max, state.cars[0]!.v);
    }
    const p = DEFAULT_PARAMS;
    const terminal = p.motorAccel / (p.motorAccel / p.maxSpeed + p.rollDrag);
    expect(state.cars[0]!.v).toBeCloseTo(terminal, 3);
    expect(max).toBeLessThan(p.maxSpeed);
  });

  it('slows down when the gas is off', () => {
    const ctx = createContext({ id: 'line', name: 'line', width: 36, segments: [{ length: 1e7, curvature: 0 }] }, 1);
    const state = createWorld(ctx);
    run(ctx, state, 3 * TICK_RATE, () => true);
    const fast = state.cars[0]!.v;
    run(ctx, state, TICK_RATE, () => false);
    expect(state.cars[0]!.v).toBeLessThan(fast * 0.1);
    expect(state.cars[0]!.v).toBeGreaterThanOrEqual(0);
  });
});

describe('finish', () => {
  it('stops a car on its lane just after the finish line and keeps it there', () => {
    const track = { id: 'oval', name: 'oval', width: 36, segments: [{ length: 1000, curvature: 0 }] };
    const ctx = createContext(track, 1, { ...DEFAULT_PARAMS }, 2);
    const state = createWorld(ctx);
    const car = state.cars[0]!;
    let ticks = 0;
    while (car.laps < 2 && ticks < 60 * TICK_RATE) {
      step(ctx, state, [true]);
      ticks++;
    }
    expect(car.laps).toBe(2);
    const finishTick = car.lapStartTick;
    run(ctx, state, 3 * TICK_RATE, () => true);
    expect(car.v).toBe(0);
    expect(car.gas).toBe(false);
    expect(car.laps).toBe(2);
    expect(car.lapStartTick).toBe(finishTick);
    expect(car.s).toBeGreaterThan(0);
    expect(car.s).toBeLessThan(DEFAULT_PARAMS.maxSpeed ** 2 / (2 * FINISH_BRAKE) + 15);
  });
});

describe('false start', () => {
  const track = { id: 'oval', name: 'oval', width: 36, segments: [{ length: 1000, curvature: 0 }] };

  it('locks the gas for 1 s when the gas is on at the first tick of a race', () => {
    const ctx = createContext(track, 2, { ...DEFAULT_PARAMS }, 5);
    const state = createWorld(ctx);
    // Car 0 pressed in the countdown, car 1 presses one tick after the start.
    run(ctx, state, FALSE_START_TICKS, (tick, car) => car === 0 || tick >= 1);
    expect(FALSE_START_TICKS).toBe(TICK_RATE);
    expect(state.cars[0]!.s).toBe(0);
    expect(state.cars[0]!.gas).toBe(false);
    expect(state.cars[1]!.s).toBeGreaterThan(0);
    run(ctx, state, 10, () => true);
    expect(state.cars[0]!.lockTicksLeft).toBe(0);
    expect(state.cars[0]!.s).toBeGreaterThan(0);
  });

  it('does not lock the gas without a race (solo mode)', () => {
    const ctx = createContext(track, 1);
    const state = createWorld(ctx);
    run(ctx, state, 10, () => true);
    expect(state.cars[0]!.s).toBeGreaterThan(0);
  });
});

describe('crash', () => {
  it('fills the slip meter and crashes with full gas on the test track', () => {
    const ctx = createContext(TEST_TRACK, 1);
    const state = createWorld(ctx);
    const events = run(ctx, state, 5 * TICK_RATE, () => true);
    const crash = events.find((e) => e.type === 'crash');
    expect(crash).toBeDefined();
    expect(state.cars[0]!.crashes).toBeGreaterThan(0);
  });

  it('puts the car back at the crash point with speed 0 after the crash time', () => {
    const ctx = createContext(TEST_TRACK, 1);
    const state = createWorld(ctx);
    while (state.cars[0]!.crashTicksLeft === 0) step(ctx, state, [true]);
    const car = state.cars[0]!;
    const crashS = car.crashS;
    const crashTick = state.tick;
    let respawnTick = -1;
    while (respawnTick < 0) {
      const events = step(ctx, state, [true]);
      if (events.some((e) => e.type === 'respawn')) respawnTick = state.tick;
    }
    expect(respawnTick - crashTick).toBe(crashTicks(ctx.params));
    expect(crashTicks(ctx.params)).toBe(Math.round(1.5 * TICK_RATE));
    expect(car.s).toBe(crashS);
    expect(car.v).toBe(0);
    expect(car.slip).toBe(0);
  });

  it('lets a careful driver finish laps without a crash', () => {
    const ctx = createContext(TEST_TRACK, 2);
    const state = createWorld(ctx);
    const events = run(ctx, state, 30 * TICK_RATE, (_, car) => carefulDriver(ctx, state, car));
    expect(events.filter((e) => e.type === 'crash')).toEqual([]);
    for (const car of state.cars) {
      expect(car.laps).toBeGreaterThanOrEqual(3);
      expect(car.bestLapTicks).toBeGreaterThan(0);
    }
  });
});

describe('lane balance', () => {
  // Segment 1 is the 180° turn, segment 8 the tight turn with R 35.
  const criticalSpeeds = (balance: number, seg: number): number[] => {
    const ctx = createContext(TEST_TRACK, 6, { ...DEFAULT_PARAMS, laneBalance: balance });
    return ctx.lanes.map((lane) => Math.sqrt(laneGrip(ctx.params, lane, seg) / Math.abs(lane.curvature[seg]!)));
  };

  it('gives all lanes the same curve speed with laneBalance = 1', () => {
    for (const seg of [1, 3, 8]) {
      const speeds = criticalSpeeds(1, seg);
      for (const v of speeds) expect(v).toBeCloseTo(speeds[0]!, 9);
    }
  });

  it('makes the inner lane slower in the curve with laneBalance = 0', () => {
    const speeds = criticalSpeeds(0, 8);
    expect(speeds[0]).toBeLessThan(speeds[5]! * 0.8);
  });

  it('does not change the grip on a straight', () => {
    const ctx = createContext(TEST_TRACK, 6);
    for (const lane of ctx.lanes) expect(laneGrip(ctx.params, lane, 0)).toBe(ctx.params.grip);
  });
});

describe('determinism', () => {
  it('gives the same hash for the same inputs', () => {
    const hashes: string[] = [];
    for (let r = 0; r < 2; r++) {
      const ctx = createContext(TEST_TRACK, 6);
      const state = createWorld(ctx);
      const rnd = lcg(42);
      run(ctx, state, 20 * TICK_RATE, () => rnd() < 0.7);
      hashes.push(hashWorld(state));
    }
    expect(hashes[0]).toBe(hashes[1]);
  });

  it('gives the same result after a restore from a saved state (needed for rollback)', () => {
    const ctx = createContext(TEST_TRACK, 3);
    const inputs: boolean[][] = [];
    const rnd = lcg(7);
    for (let t = 0; t < 2000; t++) inputs.push([rnd() < 0.6, rnd() < 0.8, rnd() < 0.5]);

    const straightRun = createWorld(ctx);
    for (const input of inputs) step(ctx, straightRun, input);

    let state = createWorld(ctx);
    for (let t = 0; t < 1000; t++) step(ctx, state, inputs[t]!);
    const saved = cloneWorld(state);
    for (let t = 1000; t < 1500; t++) step(ctx, state, inputs[t]!);
    state = cloneWorld(saved);
    for (let t = 1000; t < 2000; t++) step(ctx, state, inputs[t]!);

    expect(hashWorld(state)).toBe(hashWorld(straightRun));
  });

  it('changes the hash when the state changes', () => {
    const ctx = createContext(TEST_TRACK, 1);
    const a = createWorld(ctx);
    const b = cloneWorld(a);
    b.cars[0]!.s = 1e-9;
    expect(hashWorld(a)).not.toBe(hashWorld(b));
  });
});

describe('driving aid', () => {
  const crashOnce = (ctx: SimContext, state: WorldState): void => {
    const before = state.cars[0]!.crashes;
    while (state.cars[0]!.crashes === before) step(ctx, state, [true]);
    while (state.cars[0]!.crashTicksLeft > 0) step(ctx, state, [false]);
  };

  it('adds grip for each crash, up to grip + assistMax', () => {
    const ctx = createContext(TEST_TRACK, 1, { ...DEFAULT_PARAMS, assistUp: 0.25, assistMax: 100 });
    const state = createWorld(ctx);
    const grips: number[] = [];
    for (let n = 0; n < 6; n++) {
      crashOnce(ctx, state);
      grips.push(carGrip(ctx.params, state.cars[0]!.assist));
    }
    expect(grips).toEqual([1325, 1350, 1375, 1400, 1400, 1400]);
  });

  it('removes grip for each lap without a crash, down to the base grip', () => {
    const ctx = createContext(TEST_TRACK, 1);
    const state = createWorld(ctx);
    state.cars[0]!.assist = 0.5;
    const assists: number[] = [];
    let laps = 0;
    while (laps < 3) {
      const events = step(ctx, state, [carefulDriver(ctx, state, 0)]);
      if (events.some((e) => e.type === 'lap')) {
        laps++;
        assists.push(state.cars[0]!.assist);
      }
    }
    expect(state.cars[0]!.crashes).toBe(0);
    expect(assists).toEqual([0.25, 0, 0]);
  });

  it('does nothing with assistMax = 0', () => {
    const ctx = createContext(TEST_TRACK, 1, { ...DEFAULT_PARAMS, assistMax: 0 });
    const state = createWorld(ctx);
    crashOnce(ctx, state);
    expect(carGrip(ctx.params, state.cars[0]!.assist)).toBe(ctx.params.grip);
  });

  it('keeps the extra grip of a lap with a crash', () => {
    const ctx = createContext(TEST_TRACK, 1);
    const state = createWorld(ctx);
    crashOnce(ctx, state);
    const assist = state.cars[0]!.assist;
    const lapsBefore = state.cars[0]!.laps;
    while (state.cars[0]!.laps === lapsBefore) step(ctx, state, [carefulDriver(ctx, state, 0)]);
    expect(state.cars[0]!.assist).toBe(assist);
  });
});
