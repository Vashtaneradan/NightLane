import { describe, expect, it } from 'vitest';
import { arc, difficultyScore, lobbyTracks, planTrack, straight, trackChoices, trackDifficulty, withElements, type Segment, type TileRect, type TrackDef } from '../src/index.ts';
import { at, caseH, caseW, PHONE } from './trackRules.ts';

const track = (segments: readonly Segment[], more: Partial<TrackDef> = {}): TrackDef => ({ id: 'x', name: 'x', width: 20, segments, ...more });
const left = (radius: number, degrees: number): Segment => arc(radius, degrees, 'left');
const right = (radius: number, degrees: number): Segment => arc(radius, degrees, 'right');

const oval = (radius: number): TrackDef => track([straight(150), left(radius, 180), straight(150), left(radius, 180)]);
/** A line of U-turns to the left and to the right, and a way back. */
const serpentine = (turns: number): TrackDef => {
  const rows = Array.from({ length: turns }, (_, i) => [straight(120), (i % 2 === 0 ? left : right)(26, 180)]).flat();
  return track([...rows, straight(150), left(26, 90), straight(200), left(26, 90)]);
};

describe('difficulty of a track (KONZEPT.md, section 7.8)', () => {
  it('is easy for an oval and hard for many U-turns', () => {
    expect(trackDifficulty(oval(60))).toBe('easy');
    expect(trackDifficulty(serpentine(7))).toBe('hard');
  });

  it('grows with tighter curves and with more curves', () => {
    expect(difficultyScore(oval(24))).toBeGreaterThan(difficultyScore(oval(60)));
    expect(difficultyScore(serpentine(5))).toBeGreaterThan(difficultyScore(serpentine(3)));
  });

  it('is higher for a chicane than for the same curves with long straights between them', () => {
    // Wide and short bends: a driver never releases the gas, so only the changes of direction count.
    const bends = [left(80, 30), right(80, 30), left(80, 30), right(80, 30)];
    const chicane = track([straight(400), ...bends]);
    const apart = track(bends.flatMap((b) => [straight(100), b]));
    expect(difficultyScore(chicane)).toBeGreaterThan(difficultyScore(apart));
  });

  it('is lower with a banked curve, and higher with a crossing than with a bridge', () => {
    const plain = oval(24);
    expect(difficultyScore(withElements(plain, { banked: true, cross: true, bridge: true }))).toBeLessThan(difficultyScore(plain));
    const crossing = { a: 0, b: 2, cos: 0, sin: 1 };
    const bridge = difficultyScore({ ...plain, crossing: { ...crossing, bridge: true } });
    expect(bridge).toBe(difficultyScore(plain));
    expect(difficultyScore({ ...plain, crossing: { ...crossing, bridge: false } })).toBeGreaterThan(bridge);
  });

  it('does not depend on the zoom', () => {
    const base = serpentine(4);
    const small = track(base.segments.map((s) => ({ length: s.length / 2, curvature: s.curvature * 2 })), { scale: 0.5 });
    expect(difficultyScore(small)).toBeCloseTo(difficultyScore(base), 9);
  });

  it('puts the tracks of the lobby in the order easy, medium, hard', () => {
    const tiles: TileRect[] = [0, 1, 2, 3].map((i) => at(i, PHONE, (i % 2) * caseW(PHONE), Math.floor(i / 2) * caseH(PHONE)));
    const tracks = lobbyTracks('free', tiles, 4);
    const levels = tracks.map(trackDifficulty);
    const count = (level: string): number => levels.filter((l) => l === level).length;
    for (const level of ['easy', 'medium', 'hard']) expect(count(level)).toBeGreaterThan(0);
    expect(levels).toEqual(['easy', 'medium', 'hard'].flatMap((l) => Array<string>(count(l)).fill(l)));
    // The same tracks as from the generators, and planTrack goes through them in this order.
    expect(tracks.map((t) => t.segments)).toEqual(expect.arrayContaining(trackChoices('free', tiles, 4, { cross: true, bridge: true }).map((t) => t.segments)));
    tracks.forEach((track, v) => {
      expect(planTrack('free', tiles, 4, v)).toEqual({ ok: true, track, variant: v, variants: tracks.length });
    });
  });
});
