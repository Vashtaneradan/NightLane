import { describe, expect, it } from 'vitest';
import {
  buildLanes,
  createContext,
  createWorld,
  lineLayout,
  lineTracks,
  planTrack,
  step,
  totalTurn,
  TrackGeometry,
  twoLineLayout,
  type DeviceSetup,
  type TrackDef,
} from '../src/index.ts';

const phone = (tile: number): DeviceSetup => ({ tile, rotation: 0, widthPx: 384, heightPx: 780, mmPerPx: 0.18 });
const tablet = (tile: number): DeviceSetup => ({ tile, rotation: 0, widthPx: 820, heightPx: 1180, mmPerPx: 0.192 });
const both = { cross: true, bridge: true };

describe('figure eight', () => {
  const cases: [string, DeviceSetup[], number][] = [
    ['5 phones', [0, 1, 2, 3, 4].map(phone), 5],
    ['6 phones', [0, 1, 2, 3, 4, 5].map(phone), 6],
    ['4 phones', [0, 1, 2, 3].map(phone), 2],
    ['2 tablets', [0, 1].map(tablet), 4],
  ];
  for (const [name, devices, n] of cases) {
    it(`crosses itself once on one device, with equal lanes (${name})`, () => {
      const tiles = lineLayout(devices);
      const eights = lineTracks(tiles, n, both).filter((t) => t.crossing);
      expect(eights.map((t) => t.crossing!.bridge)).toEqual([false, true]);
      for (const track of eights) {
        expect(totalTurn(track)).toBeCloseTo(0, 9);
        expect(track.laneSwaps ?? []).toHaveLength(0);
        const lanes = buildLanes(track, n);
        for (const lane of lanes) expect(lane.length).toBeCloseTo(lanes[0]!.length, 6);
        const geo = new TrackGeometry(track);
        expect(geo.endPose.x).toBeCloseTo(geo.segStartPose[0]!.x, 6);
        expect(geo.endPose.y).toBeCloseTo(geo.segStartPose[0]!.y, 6);
        // The middles of the two diagonals are the same point, and the angle matches cos and sin.
        const { a, b, cos, sin } = track.crossing!;
        const pa = geo.centerPose(a, track.segments[a]!.length / 2);
        const pb = geo.centerPose(b, track.segments[b]!.length / 2);
        expect(pb.x).toBeCloseTo(pa.x, 6);
        expect(pb.y).toBeCloseTo(pa.y, 6);
        expect(Math.cos(pb.heading - pa.heading)).toBeCloseTo(cos, 9);
        expect(Math.sin(pb.heading - pa.heading)).toBeCloseTo(sin, 9);
        expect(Math.abs(cos)).toBeLessThanOrEqual(0.5 + 1e-9);
        // The X is on one device.
        const reach = track.width / (2 * sin) + 3;
        expect(tiles.some((t) => pa.x - reach > t.x && pa.x + reach < t.x + t.w)).toBe(true);
      }
    });
  }

  it('is the first track when the host switches it on', () => {
    const tiles = lineLayout([0, 1, 2, 3, 4].map(phone));
    const plan = planTrack('line', tiles, 3, 0, { banked: true, slick: true, cross: true, bridge: false });
    expect(plan.ok && plan.track.crossing?.bridge).toBe(false);
    const none = planTrack('line', tiles, 3, 0, { banked: true, slick: true, cross: false, bridge: false });
    expect(none.ok && none.track.crossing).toBeUndefined();
    expect(planTrack('twoLines', twoLineLayout([0, 1].map(tablet)), 2, 0, { banked: false, slick: false, cross: false, bridge: true }).ok).toBe(true);
  });

  const meet = (track: TrackDef) => {
    // Car 0 on diagonal a and car 1 on diagonal b, both at the same point near the X.
    const ctx = createContext(track, 2);
    const state = createWorld(ctx);
    const { a, b, cos, sin } = track.crossing!;
    const la = ctx.lanes[0]!;
    const lb = ctx.lanes[1]!;
    // Point of car 0 in the frame of a: (x, o0). Car 1 at u on b: (u cos - o1 sin, u sin + o1 cos).
    const o0 = la.offset;
    const o1 = lb.offset;
    const u1 = (o0 - o1 * cos) / sin;
    const x = u1 * cos - o1 * sin;
    state.cars[0]!.s = la.segStart[a]! + la.segLength[a]! / 2 + x;
    state.cars[1]!.s = lb.segStart[b]! + lb.segLength[b]! / 2 + u1;
    const events = step(ctx, state, [false, false]);
    return events.filter((e) => e.type === 'crash' && e.collision).length;
  };

  it('crashes two cars that meet in the X, but not on a bridge', () => {
    const [cross, bridge] = lineTracks(lineLayout([0, 1, 2, 3, 4].map(phone)), 2, both).filter((t) => t.crossing);
    expect(meet(cross!)).toBe(2);
    expect(meet(bridge!)).toBe(0);
  });
});
