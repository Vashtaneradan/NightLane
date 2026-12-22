import { GLIDER_STATS, STANDARD_GLIDER } from '@nightlane/shared';
import { describe, expect, it } from 'vitest';
import { VEHICLES } from '../game/vehicles.ts';
import { CARD_STEPS, gliderCard } from './gliderCard.ts';

const values = (i: number): number[] => {
  const card = gliderCard(i);
  return [...card.rows.map((r) => r.level), card.shield];
};
const card = (id: string): number[] => values(VEHICLES.findIndex((v) => v.id === id));

describe('properties of a glider in the lobby (KONZEPT.md, section 8.9)', () => {
  it('shows acceleration, top speed, grip and shield', () => {
    expect(card('shuriken')).toEqual([3, 3, 3, 3]);
    expect(card('mosquito')).toEqual([5, 2, 2, 1]);
    expect(card('stiletto')).toEqual([4, 5, 1, 2]);
    expect(card('neptune')).toEqual([1, 4, 4, 5]);
    expect(card('antares')).toEqual([2, 1, 5, 2]);
    for (let i = 0; i < VEHICLES.length; i++) {
      for (const n of values(i)) {
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(CARD_STEPS);
      }
    }
  });

  it('gives the standard glider for an unknown number', () => {
    expect(gliderCard(99)).toEqual(gliderCard(STANDARD_GLIDER));
  });

  it('never shows a glider that is not better than another one in any value', () => {
    for (let a = 0; a < GLIDER_STATS.length; a++) {
      for (let b = 0; b < GLIDER_STATS.length; b++) {
        if (a === b) continue;
        const other = values(b);
        expect(values(a).some((n, i) => n > (other[i] as number)), `${VEHICLES[a]?.name} against ${VEHICLES[b]?.name}`).toBe(true);
      }
    }
  });
});
