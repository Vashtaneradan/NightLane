import { describe, expect, it } from 'vitest';
import {
  createContext,
  createWorld,
  loopTrackProblem,
  loopTracks,
  planTrack,
  trackChoices,
  step,
  TEST_TRACK,
  type SimEvent,
  type TileRect,
  type TrackDef,
} from '../src/index.ts';
import { across, at, caseH, caseW, checkTrack, PHONE, TABLET } from './trackRules.ts';

const P = PHONE;
const L = across(PHONE);
const LAYOUTS: [string, TileRect[]][] = [
  ['two phones upright', [at(0, P, 0, 0), at(1, P, caseW(P), 0)]],
  ['a phone upright and a phone across', [at(0, P, 0, 0), at(1, L, caseW(P), caseH(P) - caseH(L))]],
  ['two phones across, one over the other', [at(0, L, 0, 0), at(1, L, 0, caseH(L))]],
  ['three phones as an L', [at(0, P, 0, 0), at(1, P, 0, caseH(P)), at(2, L, caseW(P), 0)]],
  ['phone, tablet, phone', [at(0, P, 0, 0), at(1, TABLET, caseW(P), 0), at(2, P, caseW(P) + caseW(TABLET), 0)]],
  ['a T of four phones', [at(0, L, 0, caseH(P)), at(1, L, caseW(L), caseH(P)), at(2, P, caseW(L) - caseW(P) / 2, 0), at(3, L, 2 * caseW(L), caseH(P))]],
];

describe('track generator (KONZEPT.md, section 7.6)', () => {
  for (const [name, tiles] of LAYOUTS) {
    it(`builds tracks for ${name}`, () => {
      const laneCount = Math.max(2, tiles.length);
      const tracks = loopTracks(tiles, laneCount, { cross: true, bridge: true });
      expect(tracks.length).toBeGreaterThan(0);
      for (const track of tracks) checkTrack(track, tiles, laneCount);
      // Each track has its own id.
      expect(new Set(tracks.map((t) => t.id)).size).toBe(tracks.length);
    });
  }

  it('has more than one shape to choose from', () => {
    // The L of three phones is so narrow that a loop with right angles has only one shape. The free circuits add more.
    const shapesOf = (tracks: TrackDef[]) => new Set(tracks.map((t) => t.segments.map((s) => Math.sign(s.curvature)).join(''))).size;
    expect(shapesOf(loopTracks(LAYOUTS[4]![1], 3))).toBeGreaterThan(5);
    expect(shapesOf(trackChoices('free', LAYOUTS[3]![1], 3))).toBeGreaterThan(2);
  });

  it('makes figure eights where the shape has a waist', () => {
    const tiles = LAYOUTS[3]![1];
    const tracks = loopTracks(tiles, 3, { cross: true, bridge: true });
    expect(tracks.some((t) => t.crossing && !t.crossing.bridge)).toBe(true);
    expect(tracks.some((t) => t.crossing?.bridge)).toBe(true);
    expect(loopTracks(tiles, 3).some((t) => t.crossing)).toBe(false);
  });

  it('gives the same tracks for the same layout', () => {
    const tiles = LAYOUTS[1]![1];
    // Another name skips the cache of the last results.
    const a = loopTracks(tiles, 2, { cross: true, bridge: true }, 'A');
    const b = loopTracks(tiles, 2, { cross: true, bridge: true }, 'B');
    expect(b.map((t) => ({ ...t, name: 'A' }))).toEqual(a);
  });

  it('puts a phone across next to an upright phone (planTrack, free layout)', () => {
    const plan = planTrack('free', LAYOUTS[1]![1], 2);
    expect(plan.ok).toBe(true);
  });

  it('names the devices when they touch on too short an edge', () => {
    // Two phones upright, corner to corner: the common edge is 20 mm.
    const tiles = [at(0, P, 0, 0), at(1, P, caseW(P), caseH(P) - 20)];
    expect(loopTracks(tiles, 2)).toEqual([]);
    const problem = loopTrackProblem(tiles, 2);
    expect(problem?.kind).toBe('edge');
    const plan = planTrack('free', tiles, 2);
    expect(plan.ok).toBe(false);
    if (plan.ok) return;
    expect(plan.reason).toContain('berühren sich zu wenig');
    expect(plan.tiles?.length).toBe(1);
  });

  it('adds the generator tracks to the fixed shapes of the line', () => {
    const tiles = [0, 1, 2].map((i) => at(i, P, i * caseW(P), 0));
    const plan = planTrack('line', tiles, 3);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.variants).toBeGreaterThan(3);
  });
});

/** The same track at half size: every length is half as long. */
function half(track: TrackDef): TrackDef {
  return {
    ...track,
    id: `${track.id}-half`,
    width: track.width / 2,
    segments: track.segments.map((s) => ({ length: s.length / 2, curvature: s.curvature * 2 })),
    scale: 0.5,
  };
}

describe('zoom of the simulation', () => {
  it('drives the same race on a track at half size, at half the speed', () => {
    const big = createContext(TEST_TRACK, 2);
    const small = createContext(half(TEST_TRACK), 2);
    const a = createWorld(big);
    const b = createWorld(small);
    const eventsA: SimEvent[] = [];
    const eventsB: SimEvent[] = [];
    for (let tick = 0; tick < 3000; tick++) {
      // Car 0 always gives gas and leaves the track in the curves, car 1 drives with pauses.
      const gas = [true, tick % 120 < 70];
      eventsA.push(...step(big, a, gas));
      eventsB.push(...step(small, b, gas));
    }
    expect(eventsB.map((e) => [e.type, e.car])).toEqual(eventsA.map((e) => [e.type, e.car]));
    expect(eventsB.some((e) => e.type === 'crash')).toBe(true);
    expect(eventsB.some((e) => e.type === 'lap')).toBe(true);
    a.cars.forEach((car, i) => {
      const other = b.cars[i]!;
      expect(other.laps).toBe(car.laps);
      expect(other.s).toBeCloseTo(car.s / 2, 6);
      expect(other.v).toBeCloseTo(car.v / 2, 6);
    });
  });
});
