import { describe, expect, it } from 'vitest';
import { COUNTDOWN_MS, FIRST_COUNTDOWN_MS, lineLayout, twoLineLayout, type DeviceSetup } from '@nightlane/shared';
import { lineLight, OPEN_S, startFlash, startLight, startRing } from './startSign.ts';
import { farthest } from './winWave.ts';

const phone = (tile: number): DeviceSetup => ({ tile, rotation: 0, widthPx: 390, heightPx: 844, mmPerPx: 0.16 });
const devices = (n: number): DeviceSetup[] => Array.from({ length: n }, (_, i) => phone(i));
const COUNTDOWN_S = COUNTDOWN_MS / 1000;

describe('startLight', () => {
  const tiles = twoLineLayout(devices(6));
  const start = { x: tiles[0]!.x + 10, y: tiles[0]!.y + 30 };
  const reach = farthest(start, tiles);
  const at = (t: number, calm = false) => startLight(t, reach, 36, 1, calm);

  it('closes from the whole table to the start line', () => {
    expect(at(COUNTDOWN_S)).toBeNull();
    let before = Infinity;
    for (let t = 2.9; t > 0; t -= 0.05) {
      const light = at(t)!;
      expect(light.inner).toBeLessThanOrEqual(before);
      before = light.inner;
    }
    // Early in the countdown the light is small, and all lanes at the start line stay in it.
    const light = at(2.1)!;
    expect(light.outer).toBeLessThan(phone(0).widthPx * 0.16);
    expect(light.inner).toBeGreaterThan(18);
    expect(light.dark).toBeLessThan(1);
  });

  it('starts outside of all screens, so nothing jumps', () => {
    expect(at(2.94)!.inner).toBeGreaterThan(reach);
    expect(at(2.94)!.dark).toBeLessThan(0.05);
  });

  it('gives the light back right after the start', () => {
    expect(at(-OPEN_S / 2)!.inner).toBeGreaterThan(at(0.1)!.inner);
    expect(at(-OPEN_S)).toBeNull();
    expect(lineLight(0.01)).toBe(1);
    expect(lineLight(-OPEN_S)).toBe(0);
  });

  it('does not move on a device that asks for less motion', () => {
    const sizes = [2.8, 2.5, 1, -0.1].map((t) => at(t, true)!.inner);
    expect(new Set(sizes).size).toBe(1);
    expect(at(2.8, true)!.dark).toBeLessThan(at(1, true)!.dark);
  });
});

describe('startRing', () => {
  const reach = 300;

  it('comes from the edge of the table with each number and arrives with the next one', () => {
    for (let n = FIRST_COUNTDOWN_MS / 1000; n > 0; n--) {
      expect(startRing(n, reach)!.front).toBeCloseTo(reach);
      expect(startRing(n - 0.9, reach)!.front).toBeLessThan(reach * 0.05);
      let before = Infinity;
      for (let t = n; t > n - 0.9; t -= 1 / 60) {
        const ring = startRing(t, reach)!;
        expect(ring.front).toBeLessThan(before);
        expect(ring.end).toBeGreaterThan(ring.front);
        before = ring.front;
      }
      expect(startRing(n - 0.95, reach)).toBeNull();
    }
  });

  it('is not there after the start', () => {
    expect(startRing(0, reach)).toBeNull();
    expect(startRing(-0.1, reach)).toBeNull();
  });

  it('flashes at the start line when it arrives', () => {
    expect(startFlash(2)).toBe(1);
    expect(startFlash(1.5)).toBeLessThan(0.1);
    expect(startFlash(0)).toBe(1);
    expect(startFlash(-0.3)).toBeLessThan(0.3);
  });
});
