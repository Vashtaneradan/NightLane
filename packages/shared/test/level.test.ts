import { describe, expect, it } from 'vitest';
import {
  isLevelDb,
  LEVEL_ABOVE_NOISE_DB,
  LEVEL_MAX_DB,
  LEVEL_MIN_DB,
  levelResult,
  levelSteps,
  levelTarget,
  mergeLevels,
  type LevelPass,
} from '../src/index.ts';

const pass = (mic: string, noise: number, levels: Record<string, number | null>): LevelPass => ({
  mic,
  noise,
  levels: Object.entries(levels).map(([player, db]) => ({ player, db })),
});

describe('volume matching', () => {
  it('takes the mean of the devices as the target when it is in range', () => {
    expect(levelTarget([-50, -46, -42], -80)).toBeCloseTo(-46);
  });

  it('keeps the target well audible: over the lowest level and over the noise of the room', () => {
    expect(levelTarget([-70, -66], -90)).toBe(LEVEL_MIN_DB);
    expect(levelTarget([-58, -56], -70)).toBe(-70 + LEVEL_ABOVE_NOISE_DB);
  });

  it('keeps the target below the highest level, also in a loud room', () => {
    expect(levelTarget([-20, -24], -80)).toBe(LEVEL_MAX_DB);
    expect(levelTarget([-50, -48], -40)).toBe(LEVEL_MAX_DB);
  });

  it('lowers the target to a device that cannot play louder', () => {
    expect(levelTarget([-50, -44, -42], -80, [-50])).toBe(-50);
    // Also under the lowest level: that device cannot do more.
    expect(levelTarget([-62, -44], -90, [-62])).toBe(-62);
  });

  it('has no target without a heard device', () => {
    expect(levelTarget([], -80)).toBeNull();
  });

  it('says which device must go up or down, with the presses of a volume button', () => {
    const r = levelResult([pass('a', -80, { b: -52, c: -46, d: -41 })], ['a', 'b', 'c', 'd']);
    expect(r.target).toBeCloseTo(-46.3, 1);
    expect(r.devices.map((d) => [d.player, d.advice])).toEqual([
      ['a', 'missing'],
      ['b', 'up'],
      ['c', 'ok'],
      ['d', 'down'],
    ]);
    const b = r.devices[1]!;
    expect(b.change).toBeCloseTo(5.5);
    expect(levelSteps(b.change)).toBe(2);
    expect(levelSteps(0.5)).toBe(1);
    expect(r.exact).toBe(true);
  });

  it('leaves a device that was not heard out of the mean', () => {
    const r = levelResult([pass('a', -80, { b: -45, c: null, d: -47 })], ['a', 'b', 'c', 'd']);
    expect(r.target).toBe(-46);
    expect(r.devices.find((d) => d.player === 'c')?.advice).toBe('unheard');
  });

  it('fills in the first microphone with a second pass and the difference of the two microphones', () => {
    // Microphone b hears everything 6 dB louder than microphone a.
    const first = pass('a', -80, { b: -50, c: -44, d: -47 });
    const second = pass('b', -74, { a: -36, c: -38, d: -41 });
    const merged = mergeLevels([first, second]);
    expect(merged.exact).toBe(true);
    expect(merged.levels.get('a')).toBeCloseTo(-42);
    expect(merged.levels.get('c')).toBeCloseTo(-44);
    expect(merged.levels.get('d')).toBeCloseTo(-47);
    expect(merged.noise).toBeCloseTo(-80);
    const r = levelResult([first, second], ['a', 'b', 'c', 'd']);
    expect(r.devices.every((d) => d.advice !== 'missing')).toBe(true);
  });

  it('uses the median difference, so that one odd device does not move the scale', () => {
    const first = pass('a', -80, { b: -50, c: -44, d: -47, e: -45 });
    // c was 10 dB off in the second pass (someone spoke). The other two agree on +6.
    const second = pass('b', -74, { a: -36, c: -28, d: -41, e: -39 });
    expect(mergeLevels([first, second]).levels.get('a')).toBeCloseTo(-42);
  });

  it('compares the microphones as equal when two passes have no device in common', () => {
    const merged = mergeLevels([pass('a', -80, { b: -50 }), pass('b', -78, { a: -44 })]);
    expect(merged.exact).toBe(false);
    expect(merged.levels.get('a')).toBe(-44);
    expect(merged.levels.get('b')).toBe(-50);
  });

  it('checks the levels from a client', () => {
    expect(isLevelDb(-40)).toBe(true);
    expect(isLevelDb(null)).toBe(true);
    expect(isLevelDb(Number.NaN)).toBe(false);
    expect(isLevelDb(-1000)).toBe(false);
    expect(isLevelDb('x')).toBe(false);
  });
});
