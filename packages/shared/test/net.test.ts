import { describe, expect, it } from 'vitest';
import {
  AuthoritySim,
  boundsOf,
  buildLanes,
  ClockSync,
  createContext,
  createWorld,
  DEFAULT_BEZEL_MM,
  DEFAULT_PARAMS,
  EDGE_MARGIN_MM,
  finishGraceMs,
  hashWorld,
  InputTimeline,
  lineCore,
  lineLayout,
  lineTrack,
  lineTracks,
  MAX_CORNER_RADIUS_MM,
  neededHeight,
  pauseTiming,
  raceCountdown,
  raceStands,
  raceTick,
  resumeTiming,
  ROAD_GAP_MM,
  roadWidth,
  RollbackSim,
  screenDirection,
  seamsOf,
  step,
  TEST_TRACK,
  TICK_RATE,
  TOLERANCE_TICKS,
  totalTurn,
  TrackGeometry,
  type DeviceSetup,
  type InputChange,
  type RaceTiming,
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

  it('uses one good sample, also when all samples before it were slow', () => {
    const clock = new ClockSync();
    // The page loads: the answers wait up to 3 s.
    for (let i = 0; i < 20; i++) clock.add(i * 50, i * 50 + 10 + 5000, 3000);
    expect(Math.abs(clock.offset - 5000)).toBeGreaterThan(900);
    clock.add(3100, 3110 + 5000, 3120);
    expect(clock.offset).toBe(5000);
  });

  it('drops the old samples when the local clock stood still', () => {
    const clock = new ClockSync();
    for (let t = 0; t < 40; t++) clock.add(t * 100, t * 100 + 10 + 5000, t * 100 + 20);
    expect(clock.offset).toBe(5000);
    // The phone was locked for 8 s, and its clock did not count them. The network is slower now.
    clock.add(5000, 5000 + 60 + 13000, 5120);
    expect(clock.offset).toBe(13000);
    // A slow answer alone is not a jump.
    clock.add(6000, 6000 + 500 + 13000, 6520);
    expect(clock.count).toBe(2);
  });
});

describe('race clock', () => {
  it('gives the others more time after the first car finishes a long race', () => {
    expect([3, 5, 8].map(finishGraceMs)).toEqual([20000, 20000, 32000]);
  });

  const start: RaceTiming = { startAt: 1000, from: 0, stopAt: null };

  it('stands in the countdown and runs after the start', () => {
    expect(raceTick(start, 0)).toBe(0);
    expect(raceStands(start, 0)).toBe(true);
    expect(raceCountdown(start, 0)).toBe(1);
    expect(raceTick(start, 1500)).toBe(60);
    expect(raceStands(start, 1500)).toBe(false);
    expect(raceCountdown(start, 1500)).toBe(0);
  });

  it('stops at the tick of the pause and goes on from it after the countdown', () => {
    const pause = pauseTiming(start, 90);
    expect(raceTick(pause, 1500)).toBe(60);
    expect(raceStands(pause, 1500)).toBe(false);
    expect(raceTick(pause, 9000)).toBe(90);
    expect(raceStands(pause, 9000)).toBe(true);
    expect(raceCountdown(pause, 9000)).toBe(0);
    const on = resumeTiming(pause, 20000);
    expect(raceTick(on, 18000)).toBe(90);
    expect(raceStands(on, 18000)).toBe(true);
    expect(raceCountdown(on, 18000)).toBeCloseTo(2, 9);
    expect(raceTick(on, 20500)).toBeCloseTo(150, 9);
    expect(raceStands(on, 20500)).toBe(false);
  });

  it('keeps the tick when a pause starts in a countdown', () => {
    const on = resumeTiming(pauseTiming(start, 90), 20000);
    const again = pauseTiming(on, 90);
    expect(raceTick(again, 18000)).toBe(90);
    expect(raceStands(again, 18000)).toBe(true);
    expect(raceTick(again, 30000)).toBe(90);
    expect(raceTick(pauseTiming(start, 0), 500)).toBe(0);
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

  it('uses the last input of the countdown at the start', () => {
    const ctx = createContext(TEST_TRACK, 1, undefined, 5);
    const server = new AuthoritySim(ctx, createWorld(ctx));
    // 3 s before the start the player revs the engine: press, release, press, release, all at tick 0.
    [true, false, true, false].forEach((gas, i) => expect(server.accept(0, 0, gas, i + 1, -360 + i * 10).tick).toBe(0));
    server.advanceTo(10);
    expect(server.state.cars[0]!.s).toBe(0);
    server.accept(0, 0, true, 5, -300);
    expect(server.state.cars[0]!.s).toBe(0);
  });

  it('keeps the inputs of one car in order', () => {
    const ctx = createContext(TEST_TRACK, 1);
    const server = new AuthoritySim(ctx, createWorld(ctx));
    server.accept(0, 50, true, 1, 50);
    expect(server.accept(0, 40, false, 2, 50).tick).toBe(50);
  });

  it('moves an input after the pause to the tick of the pause', () => {
    const ctx = createContext(TEST_TRACK, 1);
    const server = new AuthoritySim(ctx, createWorld(ctx));
    server.advanceTo(80);
    expect(server.accept(0, 100, true, 1, 88, 90).tick).toBe(90);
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

  it('goes back to the tick of a pause and reports the events after it again', () => {
    const ctx = createContext(TEST_TRACK, 1);
    const run = () => {
      const sim = new RollbackSim(ctx, createWorld(ctx));
      sim.apply({ car: 0, tick: 0, gas: true, seq: 1, n: 1 });
      return sim;
    };
    const straight = run();
    let crash = 0;
    while (crash === 0) if (straight.advanceTo(straight.tick + 1).some((e) => e.type === 'crash')) crash = straight.tick;

    const late = run();
    late.advanceTo(crash + 10);
    expect(late.rewindTo(crash - 5)).toBe('ok');
    expect(late.tick).toBe(crash - 5);
    expect(late.advanceTo(crash + 10).map((e) => e.type)).toEqual(['crash']);
    straight.advanceTo(crash + 10);
    expect(late.hashAt(crash + 10)).toBe(straight.hashAt(crash + 10));
    // Too far back: the state is no longer saved.
    late.advanceTo(crash + 600);
    expect(late.rewindTo(crash)).toBe('resync');
  });

  it('does not go over the tick of a pause with a snapshot', () => {
    const ctx = createContext(TEST_TRACK, 1);
    const server = new AuthoritySim(ctx, createWorld(ctx));
    server.accept(0, 0, true, 1, 0);
    server.advanceTo(100);
    const client = new RollbackSim(ctx, createWorld(ctx));
    client.advanceTo(900);
    client.load(server.state, server.pendingInputs(), 100);
    expect(client.tick).toBe(100);
    expect(client.hashAt(100)).toBe(server.hash());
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
  it('puts the devices side by side with their frames between the screens, on one centerline', () => {
    const tiles = lineLayout([portrait(1), landscape(2), portrait(0)]);
    const gap = 2 * DEFAULT_BEZEL_MM;
    expect(tiles.map((t) => t.tile)).toEqual([0, 1, 2]);
    expect(tiles[0]!.x).toBe(DEFAULT_BEZEL_MM);
    expect(tiles[1]!.x).toBeCloseTo(tiles[0]!.x + tiles[0]!.w + gap, 9);
    expect(tiles[2]!.x).toBeCloseTo(tiles[1]!.x + tiles[1]!.w + gap, 9);
    expect(tiles[2]!.w).toBeCloseTo(844 * 0.16, 9);
    for (const t of tiles) expect(t.y + t.h / 2).toBeCloseTo(0, 9);
    // The seams are in the middle of the gaps, where the devices touch.
    expect(seamsOf(tiles).map((s) => s.x1)).toEqual([tiles[1]!.x - DEFAULT_BEZEL_MM, tiles[2]!.x - DEFAULT_BEZEL_MM]);
  });

  it('uses the frame of each device and the browser bars', () => {
    const tiles = lineLayout([
      { ...portrait(0), bezelMm: 9.5, chromeMm: 20 },
      { ...portrait(1), bezelMm: 0 },
    ]);
    expect(tiles[0]!.frameX).toBe(9.5);
    expect(tiles[0]!.frameY).toBe(19.5);
    expect(tiles[1]!.x - (tiles[0]!.x + tiles[0]!.w)).toBeCloseTo(9.5, 9);
    expect(seamsOf(tiles)).toHaveLength(1);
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
  /** Centerline points with their distance along the track. */
  const samples = (track: TrackDef) => {
    const geo = new TrackGeometry(track);
    const pts = geo.sampleOffsetLine(0, 3);
    const total = track.segments.reduce((sum, seg) => sum + seg.length, 0);
    return { pts, total, step: total / (pts.length - 1) };
  };

  const check = (track: TrackDef, devices: DeviceSetup[], lanes: number): void => {
    expect(totalTurn(track)).toBeCloseTo(2 * Math.PI, 9);
    expect(track.width).toBe(roadWidth(lanes));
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
    // Two parts of the road that are far apart along the track do not touch.
    const { pts, total, step } = samples(track);
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const along = Math.min((j - i) * step, total - (j - i) * step);
        if (along < Math.PI * MAX_CORNER_RADIUS_MM + track.width) continue;
        const dx = pts[i]!.x - pts[j]!.x;
        const dy = pts[i]!.y - pts[j]!.y;
        expect(Math.sqrt(dx * dx + dy * dy)).toBeGreaterThan(track.width + ROAD_GAP_MM - 0.5);
      }
    }
  };

  it('makes closed tracks on the screens for 2 to 6 phones', () => {
    for (let n = 2; n <= 6; n++) {
      const devices = Array.from({ length: n }, (_, i) => portrait(i));
      const tracks = lineTracks(lineLayout(devices), n);
      expect(tracks.length).toBeGreaterThan(0);
      for (const t of tracks) check(t, devices, n);
    }
  });

  it('gives more and longer tracks for more phones and on big tablets', () => {
    const phones = (n: number) => lineTracks(lineLayout(Array.from({ length: n }, (_, i) => portrait(i))), 2);
    const len = (t: TrackDef) => t.segments.reduce((sum, seg) => sum + seg.length, 0);
    expect(phones(2).length).toBe(1);
    expect(len(phones(4)[0]!)).toBeGreaterThan(len(phones(2)[0]!) * 1.5);
    // Two tablets in portrait (820 x 1180 CSS px at 0.192 mm/px) have space for 4 rows.
    const tablet = (tile: number): DeviceSetup => ({ tile, rotation: 0, widthPx: 820, heightPx: 1180, mmPerPx: 0.192 });
    const devices = [tablet(0), tablet(1)];
    const tracks = lineTracks(lineLayout(devices), 2);
    expect(tracks.length).toBeGreaterThan(1);
    for (const t of tracks) check(t, devices, 2);
  });

  it('makes the road narrower for fewer players', () => {
    expect([2, 3, 4, 5, 6].map(roadWidth)).toEqual([20, 24, 28, 32, 36]);
  });

  it('visits each device of the line', () => {
    const devices = Array.from({ length: 5 }, (_, i) => portrait(i));
    const tiles = lineLayout(devices);
    for (const track of lineTracks(tiles, 5)) {
      const pts = new TrackGeometry(track).sampleOffsetLine(0, 5);
      for (const t of tiles) {
        expect(pts.some((p) => p.x > t.x && p.x < t.x + t.w)).toBe(true);
      }
    }
    expect(boundsOf(tiles).maxX).toBeCloseTo(5 * 390 * 0.16 + 9 * DEFAULT_BEZEL_MM, 9);
  });

  it('picks a variant and counts it around', () => {
    const tiles = lineLayout(Array.from({ length: 4 }, (_, i) => portrait(i)));
    const a = lineTrack(tiles, 4, 0);
    const b = lineTrack(tiles, 4, a.ok ? a.variants : 0);
    expect(a.ok && b.ok && a.track.id === b.track.id).toBe(true);
  });

  it('refuses a line with a landscape phone, because two roads do not fit', () => {
    const plan = lineTrack(lineLayout([portrait(0), landscape(1), portrait(2)]), 3);
    expect(plan.ok).toBe(false);
    expect(!plan.ok && plan.lowTile).toBe(1);
  });

  it('fits three players on mixed phones and a tablet (a bug in the first M1 version)', () => {
    const devs: DeviceSetup[] = [
      { tile: 0, rotation: 0, widthPx: 360, heightPx: 680, mmPerPx: 0.16 },
      { tile: 1, rotation: 0, widthPx: 820, heightPx: 1100, mmPerPx: 0.192 },
      { tile: 2, rotation: 0, widthPx: 384, heightPx: 740, mmPerPx: 0.16 },
    ];
    expect(lineTrack(lineLayout(devs), 3).ok).toBe(true);
  });

  it('gives the smallest line height that a track needs', () => {
    for (let n = 2; n <= 6; n++) {
      const line = (mm: number) =>
        lineLayout(Array.from({ length: n }, (_, tile) => ({ tile, rotation: 0 as const, widthPx: 390, heightPx: mm / 0.16, mmPerPx: 0.16 })));
      const h = neededHeight(line(60), n)!;
      expect(h).toBeGreaterThan(60);
      expect(h).toBeLessThan(125);
      expect(lineTrack(line(h + 0.5), n).ok).toBe(true);
      expect(lineTrack(line(h - 0.5), n).ok).toBe(false);
    }
  });

  it('puts the start line and the cars on it on one device', () => {
    for (let n = 2; n <= 6; n++) {
      const tiles = lineLayout(Array.from({ length: n }, (_, i) => portrait(i)));
      for (const track of lineTracks(tiles, n)) {
        const geo = new TrackGeometry(track);
        const lanes = buildLanes(track, n);
        const points = lanes.flatMap((l) => [geo.lanePose(l, 0), geo.lanePose(l, 6), geo.lanePose(l, l.length - 6)]);
        const inOne = tiles.some((t) => points.every((p) => p.x > t.x && p.x < t.x + t.w && p.y > t.y && p.y < t.y + t.h));
        expect(inOne).toBe(true);
      }
    }
  });

  it('gives all lanes the same length with two lane crossings, on every track and for every player count', () => {
    const setups: DeviceSetup[][] = [
      [portrait(0), portrait(1)],
      [portrait(0), portrait(1), portrait(2), portrait(3)],
      [0, 1, 2, 3, 4, 5].map(portrait),
      [0, 1].map((tile) => ({ tile, rotation: 0 as const, widthPx: 820, heightPx: 1180, mmPerPx: 0.192 })),
    ];
    let checked = 0;
    for (const devs of setups) {
      for (let n = 2; n <= 6; n++) {
        for (const track of lineTracks(lineLayout(devs), n)) {
          expect(track.laneSwaps).toHaveLength(2);
          const lanes = buildLanes(track, n);
          const geo = new TrackGeometry(track);
          const laneWidth = track.width / n;
          for (const lane of lanes) {
            expect(Math.abs(lane.length - lanes[0]!.length)).toBeLessThan(1e-9);
            // A lane is one closed path: the lap ends where it starts, on the same side.
            const end = geo.lanePose(lane, lane.length - 1e-6);
            const start = geo.lanePose(lane, 0);
            expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeLessThan(1e-3);
          }
          // Outside the crossings, two lanes are never at the same place.
          const zones = geo.swapZones;
          track.segments.forEach((seg, i) => {
            if (zones.some((z) => i >= z.from && i <= z.to)) return;
            for (const f of [0, 0.5, 1]) {
              const poses = lanes.map((l) => geo.offsetPoseAt(i, seg.length * f, l.offset, true));
              for (let x = 0; x < poses.length; x++) {
                for (let y = x + 1; y < poses.length; y++) {
                  expect(Math.hypot(poses[x]!.x - poses[y]!.x, poses[x]!.y - poses[y]!.y)).toBeGreaterThan(laneWidth * 0.99);
                }
              }
            }
          });
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('keeps each car on its own lane, and the lap times stay equal', () => {
    const plan = lineTrack(lineLayout([0, 1, 2].map(portrait)), 3);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const ctx = createContext(plan.track, 3, { ...DEFAULT_PARAMS, grip: 1e9 });
    const state = createWorld(ctx);
    for (let t = 0; t < 30 * TICK_RATE; t++) {
      step(ctx, state, [true, true, true]);
      state.cars.forEach((c, i) => expect(c.lane).toBe(i));
    }
    // Same input on all lanes: same laps and same lap times.
    expect(state.cars[0]!.laps).toBeGreaterThan(3);
    expect(state.cars.map((c) => c.laps)).toEqual([state.cars[0]!.laps, state.cars[0]!.laps, state.cars[0]!.laps]);
    expect(state.cars.map((c) => c.bestLapTicks)).toEqual([state.cars[0]!.bestLapTicks, state.cars[0]!.bestLapTicks, state.cars[0]!.bestLapTicks]);
  });

  it('crashes two cars that touch in a crossing, and only then', () => {
    const plan = lineTrack(lineLayout([0, 1, 2].map(portrait)), 2);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const ctx = createContext(plan.track, 2);
    const zone = ctx.lanes[0]!.swaps[0]!;
    // Both cars in the middle of the first crossing: they touch.
    const middle = (lane: number) => {
      const l = ctx.lanes[lane]!;
      return l.segStart[zone.from]! + l.segLength[zone.from]! / 2;
    };
    const state = createWorld(ctx);
    state.cars.forEach((c, i) => {
      c.s = middle(i);
      c.v = 500;
    });
    const events = step(ctx, state, [true, true]);
    expect(events.filter((e) => e.type === 'crash' && e.collision).map((e) => e.car)).toEqual([0, 1]);
    for (const c of state.cars) {
      expect(c.crashTicksLeft).toBeGreaterThan(0);
      expect(c.crashes).toBe(1);
      // The respawn is just after the crossing.
      const l = ctx.lanes[c.lane]!;
      expect(c.crashS).toBeCloseTo(l.segStart[zone.to]! + l.segLength[zone.to]!, 9);
    }
    // One car in the middle, the other one 30 mm before it: no collision.
    const apart = createWorld(ctx);
    apart.cars[0]!.s = middle(0);
    apart.cars[1]!.s = middle(1) - 30;
    apart.cars.forEach((c) => (c.v = 500));
    expect(step(ctx, apart, [true, true]).some((e) => e.type === 'crash')).toBe(false);
  });

  it('refuses a single phone', () => {
    expect(lineTrack(lineLayout([portrait(0)]), 1).ok).toBe(false);
  });
});
