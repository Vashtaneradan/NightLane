import { describe, expect, it } from 'vitest';
import { analyzeLevels, LEVEL_HEARD_DB, powerDb, type PowerSample } from '../src/audio/level.ts';

/** Samples every 20 ms from 0 to end, with the power of a function of the time. */
function record(end: number, power: (t: number) => number): PowerSample[] {
  const out: PowerSample[] = [];
  for (let t = 0; t <= end; t += 20) out.push({ t, p: power(t) });
  return out;
}

const dbToP = (db: number): number => 10 ** (db / 10);

describe('level analysis of the microphone', () => {
  // Room at -70 dB, tone of b at -40 dB (1000 to 2000 ms), tone of c at -55 dB (2500 to 3500 ms).
  const noise = dbToP(-70);
  const tones = [
    { player: 'b', start: 1000, end: 2000, db: -40 },
    { player: 'c', start: 2500, end: 3500, db: -55 },
    { player: 'd', start: 4000, end: 5000, db: -68 },
  ];
  const samples = record(5200, (t) => noise + tones.reduce((p, tone) => p + (t >= tone.start && t < tone.end ? dbToP(tone.db) : 0), 0));
  const windows = tones.map(({ player, start, end }) => ({ player, start: start + 250, end: end - 150 }));

  it('measures each tone without the noise of the room', () => {
    const r = analyzeLevels(samples, { start: 100, end: 900 }, windows);
    expect(r.noise).toBeCloseTo(-70, 1);
    expect(r.levels[0]).toEqual({ player: 'b', db: -40 });
    expect(r.levels[1]).toEqual({ player: 'c', db: -55 });
  });

  it('does not count a tone near the noise of the room as heard', () => {
    expect(-68 - powerDb(dbToP(-70))).toBeLessThan(LEVEL_HEARD_DB);
    const r = analyzeLevels(samples, { start: 100, end: 900 }, windows);
    expect(r.levels[2]).toEqual({ player: 'd', db: null });
  });

  it('ignores a short loud sound in a window', () => {
    const cough = samples.map((s) => (s.t >= 1300 && s.t < 1360 ? { ...s, p: dbToP(-20) } : s));
    const r = analyzeLevels(cough, { start: 100, end: 900 }, windows);
    expect(r.levels[0]?.db).toBeCloseTo(-40, 0);
  });

  it('has no level for a window without samples', () => {
    const r = analyzeLevels(samples, { start: 100, end: 900 }, [{ player: 'x', start: 9000, end: 9500 }]);
    expect(r.levels).toEqual([{ player: 'x', db: null }]);
  });
});
