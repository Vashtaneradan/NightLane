import { describe, expect, it } from 'vitest';
import {
  AuthoritySim,
  boundsOf,
  buildLanes,
  ClockSync,
  createContext,
  createWorld,
  DEFAULT_PARAMS,
  EDGE_MARGIN_MM,
  hashWorld,
  InputTimeline,
  lineCore,
  lineLayout,
  lineTrack,
  RollbackSim,
  screenDirection,
  TEST_TRACK,
  TOLERANCE_TICKS,
  totalTurn,
  TrackGeometry,
  type DeviceSetup,
  type InputChange,
  type TrackDef,
} from '../src/index.ts';

function lcg(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 0x100000000;
  };
}

/** iPhone 13 in CSS pixels. */
const PHONE = { widthPx: 390, heightPx: 844, mmPerPx: 0.16 };
const portrait = (tile: number): DeviceSetup => ({ tile, rotation: 0, ...PHONE });
const landscape = (tile: number): DeviceSetup => ({ tile, rotation: 1, ...PHONE });

describe('clock sync', () => {
  it('finds the offset with the samples that have the shortest roundtrip', () => {
    const rnd = lcg(3);
    const clock = new ClockSync();
    const trueOffset = 123456.7;
    let local = 1000;
    for (let i = 0; i < 40; i++) {
      // Asymmetric network: the way back is often much slower.
      const up = 10 + rnd() * 60;
      const down = 10 + rnd() * 120;
      const t0 = local;
      const ts = t0 + up + trueOffset;
      const t1 = t0 + up + down;
      clock.add(t0, ts, t1);
      local += 100;
    }
    expect(Math.abs(clock.offset - trueOffset)).toBeLessThan(clock.rtt / 2);
    expect(Math.abs(clock.offset - trueOffset)).toBeLessThan(10);
  });
});

describe('input timeline', () => {
  it('gives the gas of the last change at or before a tick', () => {
    const t = new InputTimeline(1);
    t.set({ car: 0, tick: 10, gas: true, seq: 1 });
    t.set({ car: 0, tick: 20, gas: false, seq: 2 });
    expect([t.gasAt(0, 9), t.gasAt(0, 10), t.gasAt(0, 19), t.gasAt(0, 20)]).toEqual([false, true, true, false]);
  });

  it('moves a change with the same seq and reports the first affected tick', () => {
    const t = new InputTimeline(1);
    t.set({ car: 0, tick: 10, gas: true, seq: 1 });
    expect(t.set({ car: 0, tick: 14, gas: true, seq: 1 })).toBe(10);
    expect(t.gasAt(0, 12)).toBe(false);
    expect(t.gasAt(0, 14)).toBe(true);
  });

  it('keeps the gas at a tick after pruning', () => {
    const t = new InputTimeline(1);
    t.set({ car: 0, tick: 10, gas: true, seq: 1 });
    t.set({ car: 0, tick: 20, gas: false, seq: 2 });
    t.set({ car: 0, tick: 30, gas: true, seq: 3 });
    t.prune(25);
    expect(t.gasAt(0, 25)).toBe(false);
    expect(t.gasAt(0, 30)).toBe(true);
  });
});

describe('server authority', () => {
  it('moves a late input to the earliest open tick', () => {
    const ctx = createContext(TEST_TRACK, 2);
    const server = new AuthoritySim(ctx, createWorld(ctx));
    server.advanceTo(100);
    const change = server.accept(0, 80, true, 1, 100 + TOLERANCE_TICKS);
    expect(change.tick).toBe(100);
    expect(server.moved).toBe(1);
    const inTime = server.accept(1, 105, true, 1, 100 + TOLERANCE_TICKS);
    expect(inTime.tick).toBe(105);
  });

  it('keeps the inputs of one car in order', () => {
    const ctx = createContext(TEST_TRACK, 1);
    const server = new AuthoritySim(ctx, createWorld(ctx));
    server.accept(0, 50, true, 1, 50);
    expect(server.accept(0, 40, false, 2, 50).tick).toBe(50);
  });
});

/**
 * A small network: each device sends its inputs to the server, the server
 * sends them to all devices. Each message has its own delay in ticks.
 */
function simulateNetwork(seed: number, cars: number, ticks: number, maxUp: number, maxDown: number) {
  const rnd = lcg(seed);
  const ctx = createContext(TEST_TRACK, cars);
  const server = new AuthoritySim(ctx, createWorld(ctx));
  const clients = Array.from({ length: cars }, () => new RollbackSim(createContext(TEST_TRACK, cars), createWorld(ctx)));
  type Msg = { at: number; deliver: () => void };
  const queue: Msg[] = [];
  // A WebSocket keeps the order of the messages on each connection.
  const lastAt = new Map<string, number>();
  const send = (channel: string, at: number, deliver: () => void): number => {
    const t = Math.max(at, lastAt.get(channel) ?? 0);
    lastAt.set(channel, t);
    queue.push({ at: t, deliver });
    return t;
  };
  const seqs = new Array<number>(cars).fill(0);
  const gas = new Array<boolean>(cars).fill(false);
  let resyncs = 0;

  for (let now = 0; now < ticks; now++) {
    // Deliver all messages that arrive now, in the order of their arrival.
    queue.sort((a, b) => a.at - b.at);
    while (queue.length > 0 && (queue[0] as Msg).at <= now) (queue.shift() as Msg).deliver();

    server.advanceTo(now - TOLERANCE_TICKS);

    for (let car = 0; car < cars; car++) {
      const client = clients[car] as RollbackSim;
      client.advanceTo(now);
      if (rnd() < 0.04) {
        gas[car] = !gas[car];
        const change: InputChange = { car, tick: now, gas: gas[car] as boolean, seq: ++seqs[car]! };
        client.apply(change);
        const arrive = send(`up${car}`, now + Math.floor(rnd() * maxUp), () => {
          const final = server.accept(car, change.tick, change.gas, change.seq, arrive);
          clients.forEach((other, k) => {
            send(`down${k}`, arrive + Math.floor(rnd() * maxDown), () => {
              if (other.apply(final) === 'resync') resyncs++;
            });
          });
        });
      }
    }
  }
  return { ctx, server, clients, resyncs, flush: () => queue.sort((a, b) => a.at - b.at).forEach((m) => m.deliver()) };
}

describe('rollback', () => {
  it('gives all devices the hash of the server when inputs come late', () => {
    const { server, clients, resyncs, flush } = simulateNetwork(11, 4, 40 * 120, 15, 15);
    flush();
    const final = server.tick;
    for (const c of clients) {
      c.advanceTo(final + 5);
      expect(c.hashAt(final)).toBe(server.hash());
    }
    expect(resyncs).toBe(0);
    expect(clients.some((c) => c.rollbacks > 0)).toBe(true);
  });

  it('also agrees when the server moves inputs that came too late', () => {
    // Up to 30 ticks (250 ms) to the server: many inputs are moved.
    const { server, clients, flush } = simulateNetwork(5, 3, 30 * 120, 30, 10);
    flush();
    expect(server.moved).toBeGreaterThan(0);
    const final = server.tick;
    for (const c of clients) {
      c.advanceTo(final + 5);
      expect(c.hashAt(final)).toBe(server.hash());
    }
  });

  it('takes over a snapshot from the server', () => {
    const ctx = createContext(TEST_TRACK, 2);
    const server = new AuthoritySim(ctx, createWorld(ctx));
    server.accept(0, 0, true, 1, 0);
    server.accept(1, 0, true, 1, 0);
    server.advanceTo(300);
    const client = new RollbackSim(createContext(TEST_TRACK, 2), createWorld(ctx));
    client.advanceTo(320);
    client.load(server.state, server.pendingInputs());
    expect(client.tick).toBe(320);
    expect(client.hashAt(300)).toBe(server.hash());
  });
});

describe('state hash', () => {
  it('changes with the physics values', () => {
    const a = createContext(TEST_TRACK, 1);
    const b = createContext(TEST_TRACK, 1, { ...DEFAULT_PARAMS, grip: DEFAULT_PARAMS.grip + 1 });
    const world = createWorld(a);
    expect(hashWorld(world, a.params)).not.toBe(hashWorld(world, b.params));
    expect(hashWorld(world, a.params)).toBe(hashWorld(world, { ...DEFAULT_PARAMS }));
  });
});

describe('line layout', () => {
  it('puts the devices side by side without gaps, on one centerline', () => {
    const tiles = lineLayout([portrait(1), landscape(2), portrait(0)]);
    expect(tiles.map((t) => t.tile)).toEqual([0, 1, 2]);
    expect(tiles[0]!.x).toBe(0);
    expect(tiles[1]!.x).toBeCloseTo(tiles[0]!.w, 9);
    expect(tiles[2]!.x).toBeCloseTo(tiles[1]!.x + tiles[1]!.w, 9);
    expect(tiles[2]!.w).toBeCloseTo(844 * 0.16, 9);
    for (const t of tiles) expect(t.y + t.h / 2).toBeCloseTo(0, 9);
  });

  it('gives the screen direction of a world direction', () => {
    // Rotation 1: the right edge of the screen points north, so east is the bottom edge.
    expect(screenDirection(0, 1)).toBe(1);
    expect(screenDirection(1, 0)).toBe(1);
    expect(screenDirection(1, 1)).toBe(2);
    expect(screenDirection(3, 2)).toBe(1);
  });
});

describe('line track', () => {
  const check = (track: TrackDef, devices: DeviceSetup[], lanes: number): void => {
    expect(totalTurn(track)).toBeCloseTo(2 * Math.PI, 9);
    const geo = new TrackGeometry(track);
    expect(geo.endPose.x).toBeCloseTo(geo.segStartPose[0]!.x, 6);
    expect(geo.endPose.y).toBeCloseTo(geo.segStartPose[0]!.y, 6);
    // The road stays on the screens, with the margin.
    const core = lineCore(lineLayout(devices));
    const b = geo.bounds();
    expect(b.minX).toBeGreaterThanOrEqual(core.minX + EDGE_MARGIN_MM - 0.01);
    expect(b.maxX).toBeLessThanOrEqual(core.maxX - EDGE_MARGIN_MM + 0.01);
    expect(b.minY).toBeGreaterThanOrEqual(core.minY + EDGE_MARGIN_MM - 0.01);
    expect(b.maxY).toBeLessThanOrEqual(core.maxY - EDGE_MARGIN_MM + 0.01);
    expect(() => buildLanes(track, lanes)).not.toThrow();
  };

  it('makes a closed loop on the screens for 2 to 6 phones', () => {
    for (let n = 2; n <= 6; n++) {
      const devices = Array.from({ length: n }, (_, i) => portrait(i));
      const plan = lineTrack(lineLayout(devices), n);
      expect(plan.ok).toBe(true);
      if (plan.ok) check(plan.track, devices, n);
    }
  });

  it('visits each device of the line', () => {
    const devices = Array.from({ length: 5 }, (_, i) => portrait(i));
    const tiles = lineLayout(devices);
    const plan = lineTrack(tiles, 5);
    if (!plan.ok) throw new Error(plan.reason);
    const pts = new TrackGeometry(plan.track).sampleOffsetLine(0, 5);
    for (const t of tiles) {
      expect(pts.some((p) => p.x > t.x && p.x < t.x + t.w)).toBe(true);
    }
    expect(boundsOf(tiles).maxX).toBeCloseTo(5 * 390 * 0.16, 9);
  });

  it('refuses a line with a landscape phone, because two roads do not fit', () => {
    const plan = lineTrack(lineLayout([portrait(0), landscape(1), portrait(2)]), 3);
    expect(plan.ok).toBe(false);
  });

  it('refuses a single phone', () => {
    expect(lineTrack(lineLayout([portrait(0)]), 1).ok).toBe(false);
  });
});
