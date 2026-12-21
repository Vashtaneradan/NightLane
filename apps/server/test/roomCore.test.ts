import { describe, expect, it } from 'vitest';
import {
  createContext,
  createWorld,
  DEFAULT_BEZEL_MM,
  GLIDER_STATS,
  LEVEL_LEAD_MS,
  LEVEL_RESULT_WAIT_MS,
  LEVEL_SLOT_MS,
  RollbackSim,
  TICK_RATE,
  trackDifficulty,
  type ServerMessage,
} from '@nightlane/shared';
import { RoomCore, type Conn, type RoomData } from '../src/roomCore.ts';

class FakeConn implements Conn {
  playerId: string | null = null;
  readonly inbox: ServerMessage[] = [];
  send(msg: ServerMessage): void {
    this.inbox.push(structuredClone(msg));
  }
  last<T extends ServerMessage['t']>(t: T): Extract<ServerMessage, { t: T }> | undefined {
    for (let i = this.inbox.length - 1; i >= 0; i--) {
      const m = this.inbox[i] as ServerMessage;
      if (m.t === t) return m as Extract<ServerMessage, { t: T }>;
    }
    return undefined;
  }
  all<T extends ServerMessage['t']>(t: T): Extract<ServerMessage, { t: T }>[] {
    return this.inbox.filter((m) => m.t === t) as Extract<ServerMessage, { t: T }>[];
  }
}

function setup() {
  let now = 1_000_000;
  let ids = 0;
  let saved: RoomData | null = null;
  const room = new RoomCore('ABCD', {
    now: () => now,
    randomId: () => `id${++ids}`,
    persist: (d) => {
      saved = structuredClone(d);
    },
  });
  const join = (name: string, token?: string): FakeConn => {
    const c = new FakeConn();
    room.open(c);
    room.message(c, { t: 'join', name, token });
    return c;
  };
  const phone = { rotation: 0 as const, widthPx: 390, heightPx: 844, mmPerPx: 0.16 };
  return {
    room,
    join,
    phone,
    advance: (ms: number) => {
      now += ms;
    },
    now: () => now,
    saved: () => saved,
  };
}

describe('lobby', () => {
  it('makes the first device the host and gives each device a color', () => {
    const { join } = setup();
    const a = join('Andrea');
    const b = join('Bea');
    const lobby = b.last('lobby')!;
    expect(lobby.players.map((p) => [p.name, p.host, p.color])).toEqual([
      ['Andrea', true, 0],
      ['Bea', false, 1],
    ]);
    expect(a.last('welcome')?.room).toBe('ABCD');
  });

  it('keeps a chosen tile in its place and fills the others in the order of the join', () => {
    const { room, join, phone } = setup();
    const a = join('A');
    join('B');
    const c = join('C');
    room.message(c, { t: 'tile', tile: 0, ...phone });
    room.message(a, { t: 'tile', tile: 2, ...phone });
    expect(c.last('lobby')!.players.map((p) => [p.name, p.position])).toEqual([
      ['A', 2],
      ['B', 1],
      ['C', 0],
    ]);
  });

  it('orders the line by the chosen tiles and swaps places for a taken tile', () => {
    const { room, join, phone } = setup();
    const a = join('A');
    const b = join('B');
    room.message(a, { t: 'tile', tile: 1, ...phone });
    room.message(b, { t: 'tile', tile: 0, ...phone });
    const lobby = b.last('lobby')!;
    expect(lobby.players.map((p) => [p.name, p.position])).toEqual([
      ['A', 1],
      ['B', 0],
    ]);
    // A takes tile 1 (index 0) from B: B gets the old place of A.
    room.message(a, { t: 'tile', tile: 0, ...phone });
    expect(a.last('error')).toBeUndefined();
    expect(
      a
        .last('lobby')!
        .players.map((p) => [p.name, p.position, p.tile])
        .sort(),
    ).toEqual([
      ['A', 0, 0],
      ['B', 1, 1],
    ]);
    // A third device can take any place, also one that the line filled for it.
    const c = join('C');
    room.message(c, { t: 'tile', tile: 0, ...phone });
    const names = c.last('lobby')!.players.sort((x, y) => x.position! - y.position!).map((p) => p.name);
    expect(names[0]).toBe('C');
    expect(new Set(names)).toEqual(new Set(['A', 'B', 'C']));
  });

  it('gives a device its place back with its token', () => {
    const { room, join, phone } = setup();
    const a = join('A');
    join('B');
    room.message(a, { t: 'tile', tile: 1, ...phone });
    const token = a.last('welcome')!.token;
    room.close(a);
    const again = join('', token);
    const me = again.last('lobby')!.players.find((p) => p.id === again.playerId)!;
    expect(me.name).toBe('A');
    expect(me.tile).toBe(1);
    expect(me.connected).toBe(true);
  });

  it('finds a smaller track for a line with a landscape phone (KONZEPT.md, section 7.6)', () => {
    const { room, join, phone } = setup();
    const a = join('A');
    const b = join('B');
    room.message(a, { t: 'tile', tile: 0, ...phone });
    room.message(b, { t: 'tile', tile: 1, ...phone, rotation: 1 });
    const plan = a.last('lobby')!.plan;
    expect(plan.ok).toBe(true);
    expect(plan.track?.scale).toBeLessThan(1);
  });

  it('starts with three devices of mixed size (two phones and a tablet)', () => {
    const { room, join } = setup();
    const a = join('A');
    const b = join('B');
    const c = join('C');
    room.message(a, { t: 'tile', tile: 0, rotation: 0, widthPx: 360, heightPx: 680, mmPerPx: 0.16 });
    room.message(b, { t: 'tile', tile: 1, rotation: 0, widthPx: 820, heightPx: 1100, mmPerPx: 0.192 });
    room.message(c, { t: 'tile', tile: 2, rotation: 0, widthPx: 384, heightPx: 740, mmPerPx: 0.16 });
    expect(a.last('lobby')!.plan.ok).toBe(true);
  });

  it('lets a player change the name in the lobby', () => {
    const { room, join } = setup();
    const a = join('A');
    room.message(a, { t: 'name', name: '  Andrea\u0007 ' });
    expect(a.last('lobby')!.players[0]!.name).toBe('Andrea');
    room.message(a, { t: 'name', name: '   ' });
    expect(a.last('lobby')!.players[0]!.name).toBe('Andrea');
  });

  it('gives each player the glider of the color until the player chooses one', () => {
    const { room, join } = setup();
    const a = join('A');
    const b = join('B');
    expect(a.last('lobby')!.players.map((p) => p.vehicle)).toEqual([0, 1]);
    room.message(b, { t: 'vehicle', vehicle: 7 });
    expect(a.last('lobby')!.players[1]!.vehicle).toBe(7);
    // Numbers outside the list change nothing.
    room.message(b, { t: 'vehicle', vehicle: 11 });
    room.message(b, { t: 'vehicle', vehicle: 2.5 });
    expect(a.last('lobby')!.players[1]!.vehicle).toBe(7);
  });

  it('takes the glider from the join, also when a player comes back', () => {
    const { room } = setup();
    const c = new FakeConn();
    room.open(c);
    room.message(c, { t: 'join', name: 'A', vehicle: 9 });
    expect(c.last('lobby')!.players[0]!.vehicle).toBe(9);
    const token = c.last('welcome')!.token;
    const d = new FakeConn();
    room.open(d);
    room.message(d, { t: 'join', name: 'A', token, vehicle: 4 });
    expect(d.last('lobby')!.players[0]!.vehicle).toBe(4);
  });

  it('lets the host switch between the tracks that fit', () => {
    const { room, join } = setup();
    const a = join('A');
    const b = join('B');
    const tablet = { rotation: 0 as const, widthPx: 820, heightPx: 1180, mmPerPx: 0.192 };
    room.message(a, { t: 'tile', tile: 0, ...tablet });
    room.message(b, { t: 'tile', tile: 1, ...tablet });
    const first = a.last('lobby')!.plan;
    expect(first.variants).toBeGreaterThan(1);
    room.message(b, { t: 'track' });
    expect(a.last('lobby')!.plan.variant).toBe(0);
    room.message(a, { t: 'track' });
    const second = a.last('lobby')!.plan;
    expect(second.variant).toBe(1);
    expect(second.track!.id).not.toBe(first.track!.id);
    // Back to the first track, then from the first to the last track and on to the first again.
    room.message(a, { t: 'track', back: true });
    expect(a.last('lobby')!.plan.track!.id).toBe(first.track!.id);
    room.message(a, { t: 'track', back: true });
    expect(a.last('lobby')!.plan.variant).toBe(first.variants - 1);
    room.message(a, { t: 'track' });
    expect(a.last('lobby')!.plan.variant).toBe(0);
    room.message(a, { t: 'track' });
    room.message(a, { t: 'start' });
    expect(b.last('race')!.track.id).toBe(second.track!.id);
  });

  it('uses the frame of each device between the screens', () => {
    const { room, join, phone } = setup();
    const a = join('A');
    const b = join('B');
    room.message(a, { t: 'tile', tile: 0, ...phone, bezelMm: 9.5 });
    room.message(b, { t: 'tile', tile: 1, ...phone, bezelMm: 99 });
    const tiles = a.last('lobby')!.plan.tiles;
    expect(tiles[0]!.frameX).toBe(9.5);
    // A frame above the limit counts as the limit.
    expect(tiles[1]!.frameX).toBe(20);
    expect(tiles[1]!.x - (tiles[0]!.x + tiles[0]!.w)).toBeCloseTo(29.5, 9);
  });

  it('lets the host switch the track elements', () => {
    const { room, join, phone } = setup();
    const a = join('A');
    const b = join('B');
    const c = join('C');
    [a, b, c].forEach((conn, i) => room.message(conn, { t: 'tile', tile: i, ...phone }));
    const withAll = a.last('lobby')!;
    expect(withAll.elements).toEqual({ banked: true, cross: true, bridge: true });
    expect(withAll.plan.track!.grip!.map((z) => z.kind)).toContain('banked');
    room.message(b, { t: 'elements', elements: { banked: false } });
    expect(a.last('lobby')!.elements.banked).toBe(true);
    room.message(a, { t: 'elements', elements: { banked: false, cross: false, bridge: false } });
    const none = a.last('lobby')!;
    expect(none.elements).toEqual({ banked: false, cross: false, bridge: false });
    expect(none.plan.track!.grip ?? []).toHaveLength(0);
    expect(none.plan.track!.crossing).toBeUndefined();
  });

  it('goes from the easy to the hard tracks, and keeps the track when the host switches an element', () => {
    const { room, join, phone } = setup();
    const conns = ['A', 'B', 'C'].map((name) => join(name));
    conns.forEach((conn, i) => room.message(conn, { t: 'tile', tile: i, ...phone }));
    const a = conns[0]!;
    const plan = () => a.last('lobby')!.plan;
    const shape = () => ({ segments: plan().track!.segments, bridge: plan().track!.crossing?.bridge });
    const levels: string[] = [];
    for (let i = 0; i < plan().variants!; i++) {
      levels.push(trackDifficulty(plan().track!));
      // Without banked curves the order can be another one.
      const before = shape();
      room.message(a, { t: 'elements', elements: { banked: false } });
      expect(plan().track!.grip ?? []).toHaveLength(0);
      expect(shape()).toEqual(before);
      room.message(a, { t: 'elements', elements: { banked: true } });
      expect(shape()).toEqual(before);
      expect(plan().variant).toBe(i);
      room.message(a, { t: 'track' });
    }
    const order = ['easy', 'medium', 'hard'];
    expect(levels).toEqual([...levels].sort((x, y) => order.indexOf(x) - order.indexOf(y)));
    expect(new Set(levels).size).toBeGreaterThan(1);
  });

  it('shows a figure eight when the host switches it on', () => {
    const { room, join, phone } = setup();
    const conns = ['A', 'B', 'C'].map((name) => join(name));
    conns.forEach((conn, i) => room.message(conn, { t: 'tile', tile: i, ...phone }));
    const a = conns[0]!;
    const plan = () => a.last('lobby')!.plan;
    room.message(a, { t: 'elements', elements: { cross: false, bridge: false } });
    expect(plan().track!.crossing).toBeUndefined();
    room.message(a, { t: 'elements', elements: { bridge: true } });
    expect(plan().track!.crossing?.bridge).toBe(true);
    room.message(a, { t: 'elements', elements: { cross: true } });
    expect(plan().track!.crossing?.bridge).toBe(false);
    // Without its kind the track is gone. The lobby shows another one.
    room.message(a, { t: 'elements', elements: { cross: false, bridge: false } });
    expect(plan().ok).toBe(true);
    expect(plan().track!.crossing).toBeUndefined();
  });

  it('gives each car the properties of its glider, until the host switches them off', () => {
    const { room, join, phone } = setup();
    const a = join('A');
    const b = join('B');
    room.message(a, { t: 'tile', tile: 0, ...phone });
    room.message(b, { t: 'tile', tile: 1, ...phone });
    room.message(b, { t: 'vehicle', vehicle: 6 });
    expect(a.last('lobby')!.gliderStats).toBe(true);
    room.message(a, { t: 'start' });
    // A has the glider of color 0 (Stiletto), B chose glider 6 (Mosquito).
    expect(b.last('race')!.gliders).toEqual([GLIDER_STATS[0], GLIDER_STATS[6]]);
  });

  it('lets only the host switch the properties of the gliders off', () => {
    const { room, join, phone } = setup();
    const a = join('A');
    const b = join('B');
    room.message(a, { t: 'tile', tile: 0, ...phone });
    room.message(b, { t: 'tile', tile: 1, ...phone });
    room.message(b, { t: 'gliderStats', on: false });
    expect(a.last('lobby')!.gliderStats).toBe(true);
    room.message(a, { t: 'gliderStats', on: false });
    expect(b.last('lobby')!.gliderStats).toBe(false);
    room.message(a, { t: 'start' });
    expect(b.last('race')!.gliders).toBeNull();
  });

  it('saves the lobby for the hibernation', () => {
    const { join, saved } = setup();
    join('A');
    expect(saved()?.players.map((p) => p.name)).toEqual(['A']);
  });
});

describe('race', () => {
  it('runs a race with the final state on the server and the same hash on the devices', () => {
    const { room, join, phone, advance, now } = setup();
    const a = join('A');
    const b = join('B');
    room.message(a, { t: 'tile', tile: 0, ...phone });
    room.message(b, { t: 'tile', tile: 1, ...phone });
    room.message(a, { t: 'start' });
    const race = b.last('race')!;
    expect(race.cars).toEqual([a.playerId, b.playerId]);
    // Between the two screens are the frames of both phones.
    expect(race.tiles[1]!.x).toBeCloseTo(390 * 0.16 + 3 * DEFAULT_BEZEL_MM, 9);

    // A device that follows only the messages of the server.
    const ctx = createContext(race.track, 2, race.params, race.laps, race.gliders);
    const device = new RollbackSim(ctx, createWorld(ctx));
    const tickAt = (t: number) => Math.floor(((t - race.startAt) * TICK_RATE) / 1000);

    advance(race.startAt - now());
    let seq = 0;
    for (let ms = 0; ms < 40000; ms += 50) {
      advance(50);
      const tick = tickAt(now());
      // A drives with short gas pulses, B with longer ones and a late message.
      if (ms % 400 === 0) room.message(a, { t: 'input', seq: ++seq, tick, gas: (ms / 400) % 3 !== 2 });
      if (ms % 700 === 0) room.message(b, { t: 'input', seq: ++seq, tick: tick - 30, gas: (ms / 700) % 2 === 0 });
      room.update();
    }
    for (const m of b.all('input')) device.apply(m);
    const hashes = b.all('hash');
    expect(hashes.length).toBeGreaterThan(20);
    const last = hashes[hashes.length - 1]!;
    while (device.tick < last.tick + 10) device.advanceTo(last.tick + 10);
    expect(device.hashAt(last.tick)).toBe(last.hash);
    // Two cars on a small loop finish 5 laps in 40 s.
    const result = a.last('result')!;
    expect(result.rows.map((r) => r.place).sort()).toEqual([1, 2]);
    // The late inputs of B were moved to the earliest open tick.
    const lateB = b.all('input').filter((m) => m.car === 1);
    expect(lateB.every((m) => m.tick >= 0)).toBe(true);
  });

  it('ends the race with a result when all devices are gone', () => {
    const { room, join, advance } = setup();
    const a = join('A');
    const watcher = join('W');
    room.message(a, { t: 'start' });
    advance(4000);
    room.update();
    room.close(a);
    room.close(watcher);
    expect(room.running).toBe(false);
  });

  it('gives a device that comes back during the race the race and a snapshot', () => {
    const { room, join, advance } = setup();
    const a = join('A');
    const b = join('B');
    room.message(a, { t: 'start' });
    advance(5000);
    room.update();
    const token = b.last('welcome')!.token;
    room.close(b);
    const again = join('B', token);
    expect(again.last('race')).toBeDefined();
    expect(again.last('state')?.state.tick).toBeGreaterThan(0);
    // The car of the device that left rolls out: its gas is off.
    expect(a.all('input').some((m) => m.car === 1 && m.gas === false)).toBe(true);
  });
});

describe('connect mode', () => {
  it('pairs two taps at the same time on two devices and makes a free layout', () => {
    const { room, join, phone, advance, now } = setup();
    const [a, b, c] = ['A', 'B', 'C'].map((n) => join(n)) as [FakeConn, FakeConn, FakeConn];
    [a, b, c].forEach((conn) => room.message(conn, { t: 'tile', tile: null, ...phone }));
    // Without the connect mode, taps do nothing.
    room.message(a, { t: 'edgeTap', edge: 1, x: 390, y: 400, at: now() });
    room.message(b, { t: 'edgeTap', edge: 3, x: 0, y: 400, at: now() });
    expect(a.last('lobby')!.links).toEqual([]);

    room.message(b, { t: 'connect', on: true });
    expect(a.last('lobby')!.connecting).toBe(true);
    // a right edge to b left edge.
    room.message(a, { t: 'edgeTap', edge: 1, x: 385, y: 400, at: now() });
    advance(120);
    room.message(b, { t: 'edgeTap', edge: 3, x: 4, y: 410, at: now() - 100 });
    let lobby = c.last('lobby')!;
    const ids = lobby.players.map((p) => p.id);
    expect(lobby.links).toEqual([{ id: 1, a: ids[0], edgeA: 1, b: ids[1], edgeB: 3 }]);
    expect(lobby.template).toBe('free');
    // c has no link yet.
    expect(lobby.plan.ok).toBe(false);
    expect(lobby.plan.reason).toContain('Noch nicht verbunden: C');
    expect(lobby.plan.loose).toEqual([ids[2]]);

    // A tap without a second tap in time makes no link.
    advance(1000);
    room.message(c, { t: 'edgeTap', edge: 0, x: 200, y: 0, at: now() });
    advance(1000);
    room.message(b, { t: 'edgeTap', edge: 2, x: 200, y: 844, at: now() });
    expect(c.last('lobby')!.links).toHaveLength(1);
    // The next tap of c pairs with the waiting tap of b: the bottom of b touches the top of c.
    advance(50);
    room.message(c, { t: 'edgeTap', edge: 0, x: 200, y: 0, at: now() });
    lobby = c.last('lobby')!;
    expect(lobby.links).toHaveLength(2);
    expect(lobby.plan.loose).toEqual([]);
    const [t0, t1, t2] = lobby.plan.tiles;
    expect(t1!.x).toBeCloseTo(t0!.x + t0!.w + 2 * DEFAULT_BEZEL_MM, 6);
    expect(t2!.y + t2!.h).toBeCloseTo(t1!.y - 2 * DEFAULT_BEZEL_MM, 6);

    // Done: the mode ends, the links stay.
    room.message(a, { t: 'connect', on: false });
    lobby = a.last('lobby')!;
    expect(lobby.connecting).toBe(false);
    expect(lobby.links).toHaveLength(2);
  });

  it('turns a device from its edge and replaces the link of the same two devices', () => {
    const { room, join, phone, now } = setup();
    const [a, b] = ['A', 'B'].map((n) => join(n)) as [FakeConn, FakeConn];
    [a, b].forEach((conn) => room.message(conn, { t: 'tile', tile: null, ...phone }));
    room.message(a, { t: 'connect', on: true });
    room.message(a, { t: 'edgeTap', edge: 1, x: 390, y: 400, at: now() });
    room.message(b, { t: 'edgeTap', edge: 3, x: 0, y: 400, at: now() });
    // Again, now with the bottom edge of b: b lies across.
    room.message(a, { t: 'edgeTap', edge: 1, x: 390, y: 300, at: now() });
    room.message(b, { t: 'edgeTap', edge: 2, x: 195, y: 844, at: now() });
    const lobby = a.last('lobby')!;
    expect(lobby.links!.map((l) => l.id)).toEqual([2]);
    const pb = lobby.players.find((p) => p.name === 'B')!;
    expect(pb.rotation).toBe(3);
    expect(lobby.plan.tiles[1]!.rotation).toBe(3);

    // Reset removes all links: the devices lie in a line again.
    room.message(b, { t: 'connect', on: true, reset: true });
    expect(a.last('lobby')!.links).toEqual([]);
    expect(a.last('lobby')!.template).toBe('line');
  });

  it('starts a race with the rotation of each device from the links', () => {
    const { room, join, now } = setup();
    const tablet = { rotation: 0 as const, widthPx: 820, heightPx: 1180, mmPerPx: 0.192 };
    const [a, b] = ['A', 'B'].map((n) => join(n)) as [FakeConn, FakeConn];
    [a, b].forEach((conn) => room.message(conn, { tile: null, t: 'tile', ...tablet }));
    room.message(a, { t: 'connect', on: true });
    room.message(a, { t: 'edgeTap', edge: 1, x: 820, y: 500, at: now() });
    room.message(b, { t: 'edgeTap', edge: 1, x: 820, y: 680, at: now() });
    room.message(a, { t: 'connect', on: false });
    expect(a.last('lobby')!.plan.ok).toBe(true);
    room.message(a, { t: 'start' });
    const race = b.last('race')!;
    // b lies upside down, its right edge touches the right edge of a.
    expect(race.tiles.map((t) => t.rotation)).toEqual([0, 2]);
  });
});

describe('volume matching', () => {
  it('lets each other device play its tone one after the other while one device measures', () => {
    const { room, join, now } = setup();
    const a = join('A');
    const b = join('B');
    const c = join('C');
    const start = now();
    room.message(b, { t: 'levelStart' });
    const level = c.last('lobby')!.level!;
    expect(level.status).toBe('measuring');
    expect(level.mic).toBe(b.playerId);
    expect(level.slots).toEqual([
      { player: a.playerId, at: start + LEVEL_LEAD_MS },
      { player: c.playerId, at: start + LEVEL_LEAD_MS + LEVEL_SLOT_MS },
    ]);
    // A second start during the pass is refused.
    room.message(a, { t: 'levelStart' });
    expect(a.last('error')?.message).toMatch(/schon gemessen/);
  });

  it('tells each device to go up or down, and fills in the measuring device with a second pass', () => {
    const { room, join } = setup();
    const a = join('A');
    const b = join('B');
    const c = join('C');
    const [ia, ib, ic] = [a.playerId!, b.playerId!, c.playerId!];
    room.message(a, { t: 'levelStart' });
    const pass1 = a.last('lobby')!.level!.pass;
    // Only the measuring device can send the result, only for the devices of the pass.
    room.message(b, { t: 'levelResult', pass: pass1, noise: -80, levels: [{ player: ic, db: -40 }] });
    expect(a.last('lobby')!.level!.status).toBe('measuring');
    room.message(a, {
      t: 'levelResult',
      pass: pass1,
      noise: -80,
      levels: [
        { player: ib, db: -50 },
        { player: ic, db: -44 },
        { player: ia, db: -10 },
      ],
    });
    let level = b.last('lobby')!.level!;
    expect(level.status).toBe('done');
    expect(level.mics).toEqual([ia]);
    expect(level.devices.map((d) => [d.player, d.advice])).toEqual([
      [ia, 'missing'],
      [ib, 'up'],
      [ic, 'down'],
    ]);
    // B holds up next and measures A. Its microphone hears 6 dB more.
    room.message(b, { t: 'levelStart', add: true });
    const pass2 = b.last('lobby')!.level!.pass;
    room.message(b, {
      t: 'levelResult',
      pass: pass2,
      noise: -74,
      levels: [
        { player: ia, db: -41 },
        { player: ic, db: -38 },
      ],
    });
    level = c.last('lobby')!.level!;
    expect(level.mics).toEqual([ia, ib]);
    // A: -41 + (-44 - -38) = -47. The mean of -47, -50 and -44 is -47.
    expect(level.devices.find((d) => d.player === ia)).toMatchObject({ db: -47, advice: 'ok' });
    expect(level.target).toBe(-47);
  });

  it('starts a new round when the device measured in the round before', () => {
    const { room, join } = setup();
    const a = join('A');
    const b = join('B');
    room.message(a, { t: 'levelStart' });
    room.message(a, { t: 'levelResult', pass: 1, noise: -80, levels: [{ player: b.playerId!, db: -50 }] });
    room.message(a, { t: 'levelStart', add: true });
    room.message(a, { t: 'levelResult', pass: 2, noise: -80, levels: [{ player: b.playerId!, db: -45 }] });
    const level = a.last('lobby')!.level!;
    expect(level.mics).toEqual([a.playerId]);
    expect(level.devices.find((d) => d.player === b.playerId)?.db).toBe(-45);
  });

  it('lowers the target to a device that cannot play louder', () => {
    const { room, join } = setup();
    const a = join('A');
    const b = join('B');
    const c = join('C');
    room.message(a, { t: 'levelStart' });
    room.message(a, {
      t: 'levelResult',
      pass: 1,
      noise: -80,
      levels: [
        { player: b.playerId!, db: -52 },
        { player: c.playerId!, db: -44 },
      ],
    });
    room.message(b, { t: 'levelMax', on: true });
    const level = c.last('lobby')!.level!;
    expect(level.target).toBe(-52);
    expect(level.devices.find((d) => d.player === b.playerId)).toMatchObject({ advice: 'ok', max: true });
    expect(level.devices.find((d) => d.player === c.playerId)?.advice).toBe('down');
  });

  it('fails a pass when the measuring device leaves, cancels, or sends no result', () => {
    const { room, join, advance } = setup();
    const a = join('A');
    const b = join('B');
    const c = join('C');
    room.message(a, { t: 'levelStart' });
    room.close(a);
    expect(b.last('lobby')!.level).toMatchObject({ status: 'failed' });

    room.message(b, { t: 'levelStart' });
    const pass = b.last('lobby')!.level!.pass;
    room.message(b, { t: 'levelCancel', pass, reason: 'B hat abgebrochen.\u0007' });
    expect(c.last('lobby')!.level).toMatchObject({ status: 'failed', reason: 'B hat abgebrochen.' });

    room.message(c, { t: 'levelStart' });
    advance(LEVEL_LEAD_MS + LEVEL_SLOT_MS + LEVEL_RESULT_WAIT_MS);
    // Without a result, the next start replaces the pass.
    room.message(b, { t: 'levelStart' });
    expect(b.last('lobby')!.level).toMatchObject({ status: 'measuring', mic: b.playerId });
  });

  it('needs a second device and works only in the lobby', () => {
    const { room, join } = setup();
    const a = join('A');
    room.message(a, { t: 'levelStart' });
    expect(a.last('error')?.message).toMatch(/mindestens zwei/);
    expect(a.last('lobby')!.level).toBeUndefined();
  });
});
