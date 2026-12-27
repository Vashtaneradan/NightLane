import { describe, expect, it } from 'vitest';
import { difficultyScore, grandPrixTracks, lobbyTracks, racePoints, standings, trackDifficulty, type SeriesRace, type TileRect } from '../src/index.ts';
import { at, caseH, caseW, PHONE } from './trackRules.ts';

/** Players from the first to the last. A player with "-" did not finish. */
const race = (...order: string[]): SeriesRace => order.map((id, i) => ({ player: id.replace('-', ''), place: id.startsWith('-') ? 0 : i + 1 }));
const table = (races: SeriesRace[]) => standings(races).map((s) => [s.player, s.points]);

describe('points of a series (KONZEPT.md, section 4.5)', () => {
  it('gives fewer points for each place and none without a finish', () => {
    expect([1, 2, 3, 4, 5, 6].map(racePoints)).toEqual([10, 7, 5, 3, 2, 1]);
    expect(racePoints(0)).toBe(0);
  });

  it('adds the points of all races and remembers the place before the last race', () => {
    const lines = standings([race('a', 'b', 'c'), race('b', '-a', '-c')]);
    expect(lines.map((s) => [s.player, s.points, s.place, s.before])).toEqual([
      ['b', 17, 1, 2],
      ['a', 10, 2, 1],
      ['c', 5, 3, 3],
    ]);
    expect(lines[1]!.places).toEqual([1, 0]);
  });

  it('lets the last race decide between players with the same points', () => {
    expect(table([race('a', 'b'), race('b', 'a')])).toEqual([
      ['b', 17],
      ['a', 17],
    ]);
    // Without points, the order in the race counts: d was farther than c.
    expect(table([race('a', 'b', '-d', '-c')]).map(([id]) => id)).toEqual(['a', 'b', 'd', 'c']);
  });

  it('has only the players of the last race, also those who came later', () => {
    const lines = standings([race('a', 'b', 'c'), race('c', 'a', 'd')]);
    expect(lines.map((s) => s.player)).toEqual(['a', 'c', 'd']);
    expect(lines[2]).toMatchObject({ places: [null, 3], points: 5, before: 0 });
    // The places before count only the players who are still here.
    expect(lines.map((s) => s.before)).toEqual([1, 2, 0]);
  });
});

describe('tracks of a Grand Prix (KONZEPT.md, section 4.5)', () => {
  const place = (i: number, x: number, y: number): TileRect => at(i, PHONE, x * caseW(PHONE), y * caseH(PHONE));
  const square = lobbyTracks('free', [0, 1, 2, 3].map((i) => place(i, i % 2, Math.floor(i / 2))), 4);
  const row = lobbyTracks('line', [0, 1, 2, 3].map((i) => place(i, i, 0)), 4);
  const tower = lobbyTracks('free', [0, 1, 2, 3].map((i) => place(i, 0, i)), 4);

  it('are one easy track, two medium ones and a hard one', () => {
    const picks = grandPrixTracks(square);
    expect(picks.map((i) => trackDifficulty(square[i]!))).toEqual(['easy', 'medium', 'medium', 'hard']);
    expect(new Set(picks).size).toBe(4);
  });

  it('are other tracks in the next Grand Prix', () => {
    const [first, second] = [grandPrixTracks(square, 0), grandPrixTracks(square, 1)];
    expect(second.filter((i) => first.includes(i)).length).toBeLessThanOrEqual(1);
  });

  it('end with the hardest track when the layout has no hard one', () => {
    expect(row.map(trackDifficulty)).not.toContain('hard');
    for (const number of [0, 1, 2, 3]) {
      const scores = grandPrixTracks(row, number).map((i) => difficultyScore(row[i]!));
      expect(scores.length).toBe(4);
      expect(scores).toEqual([...scores].sort((a, b) => a - b));
      expect(scores[3]).toBe(Math.max(...row.map(difficultyScore)));
    }
  });

  it('are fewer when fewer tracks fit', () => {
    expect(tower.length).toBeLessThan(4);
    expect(grandPrixTracks(tower).length).toBe(tower.length);
    expect(grandPrixTracks([])).toEqual([]);
  });
});
