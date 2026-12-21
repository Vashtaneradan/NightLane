import { describe, expect, it } from 'vitest';
import { SWOOSH_MS, SWOOSH_TRAIL, swooshPlan } from './swoosh.ts';

type Point = { x: number; y: number };

/** True when a circle with radius r around p does not touch the screen. */
const outside = (p: Point, r: number, w: number, h: number): boolean =>
  p.x < -r || p.y < -r || p.x > w + r || p.y > h + r;

describe('glider swoosh', () => {
  for (const [w, h] of [
    [390, 844],
    [844, 390],
    [1280, 800],
    [2560, 1440],
  ] as const) {
    it(`starts and ends outside a screen of ${w} x ${h}`, () => {
      const plan = swooshPlan(w, h);
      const glider = 50 * plan.scale;
      for (const path of [plan.a, plan.b]) {
        expect(outside(path.from, glider, w, h)).toBe(true);
        // At the end the glider and its whole trail are outside: the end of the trail
        // is SWOOSH_TRAIL behind the engines, which are 50 units behind the center.
        const length = Math.hypot(path.to.x - path.from.x, path.to.y - path.from.y);
        const back = ((SWOOSH_TRAIL + 50) * plan.scale) / length;
        const tail = { x: path.to.x + (path.from.x - path.to.x) * back, y: path.to.y + (path.from.y - path.to.y) * back };
        expect(outside(tail, 20 * plan.scale, w, h)).toBe(true);
      }
    });

    it(`lets the gliders pass each other in the middle of ${w} x ${h}`, () => {
      const plan = swooshPlan(w, h);
      // Opposite directions, symmetric to the middle of the screen.
      expect(plan.a.from.x + plan.b.from.x).toBeCloseTo(w);
      expect(plan.a.from.y + plan.b.from.y).toBeCloseTo(h);
      expect(plan.a.to.x + plan.b.to.x).toBeCloseTo(w);
      // The teal glider flies to the top right.
      expect(plan.a.to.x).toBeGreaterThan(plan.a.from.x);
      expect(plan.a.to.y).toBeLessThan(plan.a.from.y);
    });
  }

  it('fades in the new screen while the gliders cross', () => {
    const plan = swooshPlan(390, 844);
    // The gliders cross the middle at this time.
    const a = plan.a;
    const mid = { x: 195, y: 422 };
    const t = Math.hypot(mid.x - a.from.x, mid.y - a.from.y) / Math.hypot(a.to.x - a.from.x, a.to.y - a.from.y);
    const cross = t * SWOOSH_MS;
    expect(plan.fadeAt).toBeGreaterThan(0);
    expect(plan.fadeAt).toBeLessThan(cross);
    expect(plan.fadeAt + plan.fadeMs).toBeGreaterThan(cross);
    expect(plan.fadeAt + plan.fadeMs).toBeLessThan(SWOOSH_MS);
  });

  it('keeps the gliders at a useful size', () => {
    expect(swooshPlan(280, 500).scale).toBe(0.8);
    expect(swooshPlan(390, 844).scale).toBeCloseTo(390 / 380);
    expect(swooshPlan(3840, 2160).scale).toBe(1.8);
  });
});
