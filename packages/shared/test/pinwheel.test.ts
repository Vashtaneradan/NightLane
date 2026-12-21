import { describe, expect, it } from 'vitest';
import { arc, straight, trackChoices, type Segment, type TileRect, type TrackDef } from '../src/index.ts';
import { loopSearch } from '../src/track/loopTrack.ts';
import { isPinwheel } from '../src/track/pinwheel.ts';
import { across, at, caseH, caseW, PHONE } from './trackRules.ts';

/** A track of four equal parts that each turn left by 90° in total. */
const fourTimes = (part: Segment[], heading = 0): TrackDef => ({
  id: 'test',
  name: 'Test',
  width: 28,
  segments: [part, part, part, part].flat(),
  origin: { x: 0, y: 0, heading },
});
const left = (r = 10): Segment => arc(r, 90, 'left');
const right = (r = 10): Segment => arc(r, 90, 'right');

/** Four arms with a hook at each end. */
const HOOKS = [straight(30), right(), straight(20), left(), straight(5), left(), straight(50), left(), straight(60), right()];
/** A square with a dent in each side, near one corner. */
const DENTS = [straight(50), left(), right(), straight(5), right(), left(), straight(10), left()];
/** Four equal arms without hooks. */
const PLUS = [straight(30), left(), straight(15), left(), straight(30), right()];

/** Four phones around a square hole. */
const ring = (): TileRect[] => {
  const L = across(PHONE);
  return [at(0, PHONE, 0, 0), at(1, L, caseW(PHONE), 0), at(2, PHONE, caseW(L), caseW(PHONE)), at(3, L, 0, caseH(PHONE))];
};
const BOTH = { cross: true, bridge: true };

describe('pinwheel shapes (KONZEPT.md, section 7.7)', () => {
  it('finds four arms that bend to the same side, in both directions and at any angle', () => {
    for (const part of [HOOKS, DENTS]) {
      const net = part.reduce((sum, s) => sum + s.length * s.curvature, 0);
      expect(net).toBeCloseTo(Math.PI / 2, 9);
      for (const heading of [0, 0.4, 2.5, -1]) {
        expect(isPinwheel(fourTimes(part, heading))).toBe(true);
        expect(isPinwheel(fourTimes([...part].reverse(), heading))).toBe(true);
      }
    }
  });

  it('keeps a circle, a square and a plus', () => {
    for (const part of [[left(60)], [straight(80), left(20)], PLUS]) {
      for (const heading of [0, 0.4, 2.5]) expect(isPinwheel(fourTimes(part, heading))).toBe(false);
    }
  });

  it('is not in the list of four phones as a ring, although the generator finds it', () => {
    for (const lanes of [3, 4]) {
      expect(loopSearch(ring(), lanes, BOTH, 'Test').tracks.some(isPinwheel), `${lanes} lanes`).toBe(true);
      const tracks = trackChoices('free', ring(), lanes, BOTH);
      expect(tracks.filter(isPinwheel)).toEqual([]);
      expect(tracks.length).toBeGreaterThanOrEqual(5);
    }
  });
});
