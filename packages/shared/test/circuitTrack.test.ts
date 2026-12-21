import { describe, expect, it } from 'vitest';
import {
  arc,
  centerlineLength,
  createContext,
  createWorld,
  step,
  straight,
  trackChoices,
  trackDifficulty,
  trackScale,
  type TileRect,
  type TrackDef,
} from '../src/index.ts';
import { circuitTracks } from '../src/track/circuitTrack.ts';
import { angleOf } from '../src/track/course.ts';
import { loopSearch } from '../src/track/loopTrack.ts';
import { MIN_NARROW_DISTANCE, MIN_SHAPE_DISTANCE, mostTracks, pickVaried, shapeDistance, shapeOf } from '../src/track/variety.ts';
import { across, at, caseH, caseW, checkTrack, PHONE, TABLET, type Device } from './trackRules.ts';

const P = PHONE;
const L = across(PHONE);
const grid = (d: Device, cols: number, rows: number): TileRect[] =>
  Array.from({ length: cols * rows }, (_, i) => at(i, d, (i % cols) * caseW(d), Math.floor(i / cols) * caseH(d)));

const SQUARE = grid(P, 2, 2);
const LAYOUTS: [string, TileRect[]][] = [
  ['two phones upright', grid(P, 2, 1)],
  ['three phones side by side', grid(P, 3, 1)],
  ['four phones as a square', SQUARE],
  ['four phones across as a square', grid(L, 2, 2)],
  ['five phones, three and two', grid(P, 3, 2).slice(0, 5)],
  ['six phones, three and three', grid(P, 3, 2)],
  ['a tablet and two phones', [at(0, TABLET, 0, 0), at(1, P, caseW(TABLET), 0), at(2, P, caseW(TABLET), caseH(P))]],
];
/** Layouts with short edges or long arms, with the least number of tracks. */
const NARROW: [string, number, TileRect[]][] = [
  ['two phones upright, one over the other', 4, grid(P, 1, 2)],
  ['four phones as a T', 3, [at(0, L, 0, caseH(P)), at(1, L, caseW(L), caseH(P)), at(2, P, 1.5 * caseW(L) - caseW(P) / 2, 0), at(3, L, 2 * caseW(L), caseH(P))]],
  ['four phones as a ring', 5, [at(0, P, 0, 0), at(1, L, caseW(P), 0), at(2, P, caseW(L), caseW(P)), at(3, L, 0, caseH(P))]],
  [
    'five phones as a cross',
    5,
    [at(0, P, caseW(P), 0), at(1, P, 0, caseH(P) - 30), at(2, P, caseW(P), caseH(P)), at(3, P, 2 * caseW(P), caseH(P) - 30), at(4, P, caseW(P), 2 * caseH(P))],
  ],
  ['six phones, three rows of two', 5, grid(P, 2, 3)],
  ['six phones across, two rows of three', 5, grid(L, 3, 2)],
  [
    'six phones as a ring',
    3,
    [
      at(0, L, 0, 0),
      at(1, L, caseW(L), 0),
      at(2, P, 2 * caseW(L) - caseW(P), caseW(P)),
      at(3, L, caseW(L), caseW(P) + caseH(P)),
      at(4, L, 0, caseW(P) + caseH(P)),
      at(5, P, 0, caseW(P)),
    ],
  ],
];
const BOTH = { cross: true, bridge: true };

/** A loop that only turns left: a circle, an oval or a rectangle with round corners. */
const isOval = (t: TrackDef): boolean => !t.crossing && t.segments.every((s) => s.curvature >= 0);

describe('choice of tracks (KONZEPT.md, section 7.7)', () => {
  for (const [name, tiles] of LAYOUTS) {
    it(`has many different tracks for ${name}, and each keeps the rules`, () => {
      const tracks = trackChoices('free', tiles, tiles.length, BOTH);
      expect(tracks.length).toBe(mostTracks(tiles.length));
      for (const track of tracks) checkTrack(track, tiles, tiles.length);
      expect(new Set(tracks.map((t) => t.id)).size).toBe(tracks.length);
      // At most one oval in the first six, and at most two at all.
      expect(tracks.slice(0, 6).filter(isOval).length).toBeLessThanOrEqual(1);
      expect(tracks.filter(isOval).length).toBeLessThanOrEqual(2);
      // Two tracks never look nearly the same. Only a figure eight can come as a crossing and as a bridge.
      const shapes = tracks.map(shapeOf);
      tracks.forEach((a, i) => {
        tracks.slice(0, i).forEach((b, j) => {
          if (a.crossing && b.crossing && a.crossing.bridge !== b.crossing.bridge) return;
          expect(shapeDistance(shapes[i]!, shapes[j]!)).toBeGreaterThanOrEqual(MIN_SHAPE_DISTANCE - 1e-9);
        });
      });
    });
  }

  for (const [name, least, tiles] of NARROW) {
    it(`has at least ${least} tracks for ${name}, and each keeps the rules`, () => {
      const tracks = trackChoices('free', tiles, tiles.length, BOTH);
      expect(tracks.length).toBeGreaterThanOrEqual(least);
      expect(tracks.length).toBeLessThanOrEqual(mostTracks(tiles.length));
      for (const track of tracks) checkTrack(track, tiles, tiles.length);
    });
  }

  it('has up to 8 tracks for two devices, 10 for three, and 12 for more', () => {
    expect([2, 3, 4, 5, 6].map(mostTracks)).toEqual([8, 10, 12, 12, 12]);
  });

  it('does not have only hard tracks', () => {
    for (const [name, tiles] of LAYOUTS) {
      const hard = trackChoices('free', tiles, tiles.length, BOTH).filter((t) => trackDifficulty(t) === 'hard').length;
      expect(hard, name).toBeLessThanOrEqual(0.75 * mostTracks(tiles.length));
    }
  });

  it('starts with a figure eight on four phones as a square, when it is switched on', () => {
    expect(trackChoices('free', SQUARE, 4, BOTH)[0]!.crossing).toBeDefined();
    expect(trackChoices('free', SQUARE, 4).some((t) => t.crossing)).toBe(false);
    expect(trackChoices('free', SQUARE, 4, { cross: false, bridge: true }).every((t) => !t.crossing || t.crossing.bridge)).toBe(true);
  });

  it('has a crossing and a bridge when both are switched on', () => {
    for (const [, tiles] of LAYOUTS) {
      const eights = trackChoices('free', tiles, tiles.length, BOTH).filter((t) => t.crossing);
      if (eights.length === 0) continue;
      expect(eights.some((t) => t.crossing!.bridge)).toBe(true);
      expect(eights.some((t) => !t.crossing!.bridge)).toBe(true);
    }
  });

  it('has tracks at a large zoom that are no ovals on four phones as a square', () => {
    const large = trackChoices('free', SQUARE, 4, BOTH).filter((t) => trackScale(t) >= 0.7 && !isOval(t));
    expect(large.length).toBeGreaterThanOrEqual(3);
  });

  it('lets each lane drive all tracks to the end of a lap', () => {
    for (const track of trackChoices('free', SQUARE, 4, BOTH)) {
      for (let lane = 0; lane < 4; lane++) {
        const ctx = createContext(track, 4);
        const state = createWorld(ctx);
        // Only one car drives, slowly enough for each curve.
        const slow = 120 * Math.sqrt(trackScale(track)) * trackScale(track);
        for (let t = 0; t < 120 * 60 && state.cars[lane]!.laps < 1; t++) step(ctx, state, state.cars.map((c, i) => i === lane && c.v < slow));
        expect(state.cars[lane]!.laps).toBe(1);
        expect(state.cars[lane]!.crashes).toBe(0);
      }
    }
  });
});

describe('free circuits', () => {
  it('gives the same circuits for the same layout', () => {
    const { corners } = loopSearch(SQUARE, 4, BOTH, 'x');
    const a = circuitTracks(SQUARE, 4, BOTH, 'x', corners);
    expect(a.length).toBeGreaterThan(10);
    expect(circuitTracks(SQUARE, 4, BOTH, 'x', corners)).toEqual(a);
  });

  it('finds the angle from cos and sin without inexact functions', () => {
    for (let i = 0; i <= 200; i++) {
      const angle = (Math.PI * i) / 200;
      expect(angleOf(Math.cos(angle), Math.sin(angle))).toBeCloseTo(angle, 13);
    }
  });
});

describe('difference of two shapes', () => {
  const track = (id: string, segments: TrackDef['segments']): TrackDef => ({ id, name: id, width: 20, segments });
  const oval = (id: string, long: number, short: number, r: number): TrackDef => {
    const corner = arc(r, 90, 'left');
    return track(id, [straight(long), corner, straight(short), corner, straight(long), corner, straight(short), corner]);
  };
  /** A loop with a dent in one long side, at a part of the side from 0 to 1. */
  const bean = (id: string, place: number): TrackDef => {
    const left = arc(30, 90, 'left');
    const bend = (d: 'left' | 'right') => arc(30, 60, d);
    const dent = [bend('left'), bend('right'), bend('right'), bend('left')];
    const width = 4 * 30 * (Math.sqrt(3) / 2);
    return track(id, [straight(150), left, straight(30), left, straight((150 - width) * place), ...dent, straight((150 - width) * (1 - place)), left, straight(30), left]);
  };
  /** An L: one full turn to the right between the left turns. */
  const hook = (id: string): TrackDef => {
    const left = arc(30, 90, 'left');
    return track(id, [straight(200), left, straight(20), left, straight(90), arc(30, 90, 'right'), straight(90), left, straight(20), left, straight(200), left]);
  };
  const distance = (a: TrackDef, b: TrackDef): number => shapeDistance(shapeOf(a), shapeOf(b));

  it('does not depend on the size and the start', () => {
    const a = bean('a', 0.3);
    const big = track('big', a.segments.map((s) => ({ length: 2 * s.length, curvature: s.curvature / 2 })));
    const moved = track('moved', [...a.segments.slice(5), ...a.segments.slice(0, 5)]);
    expect(distance(a, big)).toBeLessThan(1e-6);
    expect(distance(a, moved)).toBeLessThan(0.1);
  });

  it('grows from two ovals over one small dent to a loop with an arm', () => {
    const oval150 = oval('a', 150, 30, 30);
    expect(distance(oval('a', 100, 30, 30), oval('b', 130, 40, 34))).toBeLessThan(MIN_NARROW_DISTANCE);
    expect(distance(oval150, bean('b', 0.5))).toBeGreaterThan(MIN_NARROW_DISTANCE);
    expect(distance(oval150, bean('b', 0.5))).toBeLessThan(MIN_SHAPE_DISTANCE);
    expect(distance(oval150, hook('c'))).toBeGreaterThan(MIN_SHAPE_DISTANCE);
  });

  it('chooses one track of each shape, and starts with the given one', () => {
    const ovals = [oval('o1', 100, 30, 30), oval('o2', 110, 30, 30), oval('o3', 120, 34, 32)];
    const beans = [bean('b1', 0.5), bean('b2', 0.48)];
    const picked = pickVaried([...ovals, ...beans], ovals[1], 12);
    expect(picked.length).toBe(2);
    expect(picked[0]!.id).toBe('o2');
    expect(picked[1]!.id).toMatch(/^b/);
    expect(centerlineLength(picked[1]!)).toBeGreaterThan(0);
    expect(pickVaried([], undefined, 12)).toEqual([]);
  });

  it('takes the crossing and the bridge in turns', () => {
    // A figure eight with two lobes that have different straights, as a crossing and as a bridge with the same segments.
    const eight = (id: string, one: number, two: number): TrackDef[] => {
      const lobe = (d: 'left' | 'right', side: number) => [arc(30, 135, d), straight(side), arc(30, 90, d)];
      const segments = [straight(120), ...lobe('left', one), straight(120), ...lobe('right', two)];
      return [false, true].map((bridge) => ({ ...track(`${id}-${bridge ? 'bridge' : 'cross'}`, segments), crossing: { a: 0, b: 4, cos: 0, sin: 1, bridge } }));
    };
    const one = eight('one', 10, 10);
    expect(pickVaried(one, one[0], 12).map((t) => t.id)).toEqual(['one-cross', 'one-bridge']);
    const both = [...one, ...eight('two', 10, 400)];
    expect(pickVaried(both, one[0], 12).map((t) => t.id)).toEqual(['one-cross', 'two-bridge']);
    // Only one kind is switched on.
    const bridges = both.filter((t) => t.crossing!.bridge);
    expect(pickVaried(bridges, bridges[0], 12).map((t) => t.id)).toEqual(['one-bridge', 'two-bridge']);
  });
});
