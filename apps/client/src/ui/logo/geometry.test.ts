import { describe, expect, it } from 'vitest';
import { VEHICLES } from '../../game/vehicles.ts';
import { LOGO_PAIRS, TWIN_TRAIL_WIDTH, bezierTime, engineSpots, nightMix, randomSequence, ship, taper } from './geometry.ts';
import { qrLogoBox } from './qr.ts';

const byId = (id: string) => VEHICLES.find((v) => v.id === id)!;

describe('logo', () => {
  it('finds the engines of each glider, not the light lines', () => {
    expect(engineSpots(byId('stiletto'))).toEqual([{ x: -49.5, y: 0 }]);
    expect(engineSpots(byId('mosquito'))).toHaveLength(1);
    expect(engineSpots(byId('nightjar'))).toEqual([
      { x: -49.2, y: -25.4 },
      { x: -49.2, y: 25.4 },
    ]);
    for (const id of ['pollux', 'neptune', 'dragonfly']) expect(engineSpots(byId(id))).toHaveLength(2);
    for (const v of VEHICLES) expect(engineSpots(v).length).toBeGreaterThan(0);
  });

  it('shows only gliders that exist, each glider once', () => {
    const ids = LOGO_PAIRS.flat();
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(byId(id)).toBeDefined();
  });

  it('gives each engine its own trail', () => {
    const stiletto = ship('stiletto', 'a');
    expect(stiletto.trails).toEqual([{ y: -0, width: 1 }]);
    const nightjar = ship('nightjar', 'a');
    expect(nightjar.trails).toHaveLength(2);
    expect(nightjar.trails.map((t) => t.width)).toEqual([TWIN_TRAIL_WIDTH, TWIN_TRAIL_WIDTH]);
    // Mirrored like the glider paths, symmetric around the middle.
    expect((nightjar.trails[0]?.y ?? 0) + (nightjar.trails[1]?.y ?? 0)).toBeCloseTo(0);
    expect(nightjar.trails[0]?.y).toBeGreaterThan(0);
  });

  it('puts the two lanes opposite each other', () => {
    const a = ship('stiletto', 'a');
    const b = ship('shuriken', 'b');
    expect(a.color).not.toBe(b.color);
    expect(a.pos.x + b.pos.x).toBeCloseTo(940);
    expect(a.pos.y + b.pos.y).toBeCloseTo(580);
    expect(a.pos.y).toBeLessThan(b.pos.y);
  });

  it('draws a closed trail outline from no width to full width', () => {
    const d = taper(-100, 0, 20, 1);
    expect(d.startsWith('M-100.0 -0.0')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    expect(d).toContain('0.0 -10.0');
    expect(d).toContain('0.0 10.0');
  });

  it('finds the time of a progress on an ease curve', () => {
    expect(bezierTime(0.5, [0, 0, 1, 1])).toBeCloseTo(0.5, 3);
    const t1 = bezierTime(0.5, [0.12, 0.8, 0.2, 1]);
    const t2 = bezierTime(0.9, [0.12, 0.8, 0.2, 1]);
    expect(t1).toBeLessThan(t2);
    expect(t1).toBeLessThan(0.2);
  });

  it('flickers the same way each time', () => {
    const a = randomSequence(11);
    const b = randomSequence(11);
    const xs = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(xs);
    for (const x of xs) expect(x > 0 && x < 1).toBe(true);
  });

  it('mixes a color with the night background', () => {
    expect(nightMix('#ffffff', 1)).toBe('rgb(255 255 255)');
    expect(nightMix('#ffffff', 0)).toBe('rgb(5 8 15)');
  });

  it('puts the icon in the middle of the QR code and covers little of it', () => {
    for (const size of [33, 37, 45, 53]) {
      const { from, to } = qrLogoBox(size, 4);
      expect(from).toBe(size - to);
      expect(Number.isInteger(from)).toBe(true);
      const share = (to - from) ** 2 / (size - 8) ** 2;
      expect(share).toBeGreaterThan(0.03);
      expect(share).toBeLessThan(0.07);
    }
  });
});
