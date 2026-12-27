import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS, GLIDER_STATS } from '@nightlane/shared';
import { COUNTDOWN_GUIDE_SIZE, COUNTDOWN_SIZE, HUD_SIZES, kmh, placeCountdown, placeHud, racePlaces, TACHO_MAX_KMH, type HudPlacement, type HudSize, type KeepClear } from './hud.ts';

const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };

/** Points on a straight line from a to b, one point each 4 px. */
function line(a: { x: number; y: number }, b: { x: number; y: number }): { x: number; y: number }[] {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 4);
  return Array.from({ length: n + 1 }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }));
}

function size(form: string): HudSize {
  return HUD_SIZES.find((s) => s.form === form) as HudSize;
}

/** Smallest distance from the HUD box to a road point. */
function gap(p: { x: number; y: number }, s: HudSize, road: { x: number; y: number }[]): number {
  return Math.min(
    ...road.map((q) => {
      const dx = Math.max(p.x - q.x, 0, q.x - (p.x + s.width));
      const dy = Math.max(p.y - q.y, 0, q.y - (p.y + s.height));
      return Math.hypot(dx, dy);
    }),
  );
}

describe('kmh', () => {
  it('uses the scale 1:450', () => {
    expect(kmh(1000)).toBeCloseTo(1620);
    // The standard glider (Shuriken) at its top speed.
    expect(Math.round(kmh(DEFAULT_PARAMS.maxSpeed))).toBe(551);
  });

  it('keeps all gliders on the tacho scale', () => {
    for (const g of GLIDER_STATS) {
      expect(kmh(g.maxSpeed)).toBeLessThan(TACHO_MAX_KMH);
      expect(kmh(g.maxSpeed)).toBeGreaterThan(TACHO_MAX_KMH * 0.7);
    }
  });
});

describe('racePlaces', () => {
  it('sorts by distance', () => {
    const cars = [
      { laps: 1, lapStartTick: 100, distance: 1500 },
      { laps: 1, lapStartTick: 90, distance: 1800 },
      { laps: 0, lapStartTick: 0, distance: 900 },
    ];
    expect(racePlaces(cars, 3)).toEqual([2, 1, 3]);
  });

  it('puts cars in the finish first, in the order of the finish', () => {
    const cars = [
      { laps: 3, lapStartTick: 520, distance: 3100 },
      { laps: 2, lapStartTick: 400, distance: 3050 },
      { laps: 3, lapStartTick: 500, distance: 3000 },
    ];
    expect(racePlaces(cars, 3)).toEqual([2, 3, 1]);
  });

  it('keeps the start order when the distances are the same', () => {
    const cars = [0, 1, 2].map(() => ({ laps: 0, lapStartTick: 0, distance: 0 }));
    expect(racePlaces(cars, 3)).toEqual([1, 2, 3]);
  });
});

describe('placeHud', () => {
  it('takes the wide form in the top left corner when the screen is free', () => {
    const p = placeHud({ width: 390, height: 844, insets: NO_INSETS, road: [], radius: 100 });
    expect(p).toEqual({ form: 'wide', x: 10, y: 10, free: true });
  });

  it('keeps the safe area free', () => {
    const p = placeHud({ width: 390, height: 844, insets: { top: 47, right: 0, bottom: 34, left: 0 }, road: [], radius: 100 });
    expect(p.y).toBeGreaterThanOrEqual(57);
    expect(p.x).toBe(10);
  });

  it('goes below a road at the top of the screen', () => {
    const road = line({ x: -50, y: 120 }, { x: 440, y: 120 });
    const p = placeHud({ width: 390, height: 844, insets: NO_INSETS, road, radius: 100 });
    expect(p.form).toBe('wide');
    expect(p.free).toBe(true);
    expect(p.y).toBeGreaterThanOrEqual(220);
    expect(gap(p, size('wide'), road)).toBeGreaterThanOrEqual(100);
  });

  it('goes into the middle of a free band between two roads', () => {
    const road = [...line({ x: -50, y: 100 }, { x: 440, y: 100 }), ...line({ x: -50, y: 700 }, { x: 440, y: 700 })];
    const p = placeHud({ width: 390, height: 844, insets: NO_INSETS, road, radius: 80 });
    expect(p.form).toBe('wide');
    // At the left edge, and in the middle between y = 180 and y = 620.
    expect(p.x).toBe(10);
    expect(Math.abs(p.y + size('wide').height / 2 - 400)).toBeLessThanOrEqual(6);
  });

  it('takes the narrow form in a gap that is too small for the wide form', () => {
    // Two vertical roads with a gap of about 170 px between their edges.
    const road = [...line({ x: 60, y: -50 }, { x: 60, y: 900 }), ...line({ x: 330, y: -50 }, { x: 330, y: 900 })];
    const p = placeHud({ width: 390, height: 844, insets: NO_INSETS, road, radius: 50, margin: 10 });
    expect(p.form).toBe('narrow');
    expect(p.free).toBe(true);
    expect(gap(p, size('narrow'), road)).toBeGreaterThanOrEqual(50);
  });

  it('takes the small form at the place with the least road when nothing is free', () => {
    const road = line({ x: 195, y: -50 }, { x: 195, y: 900 });
    const p = placeHud({ width: 390, height: 844, insets: NO_INSETS, road, radius: 400 });
    expect(p.form).toBe('small');
    expect(p.free).toBe(false);
    // Nearest to a screen edge, away from the road in the middle.
    expect(p.x === 10 || p.x === 390 - 10 - size('small').width).toBe(true);
  });

  it('can use the right edge', () => {
    // The road takes the left part of a landscape screen.
    const road = line({ x: 200, y: -50 }, { x: 200, y: 450 });
    const p = placeHud({ width: 844, height: 390, insets: NO_INSETS, road, radius: 150 });
    expect(p.form).toBe('wide');
    expect(p.x).toBeGreaterThanOrEqual(350);
    expect(p.x + size('wide').width).toBeLessThanOrEqual(834);
  });
});

describe('placeCountdown', () => {
  const box = COUNTDOWN_SIZE;
  const hud: HudPlacement = { form: 'small', x: 10, y: 10, free: false };
  const place = (keepClear: KeepClear | null, h = hud, width = 390, height = 844) => placeCountdown({ width, height, hud: h, box, keepClear });
  /** True when the countdown and a round place do not touch. */
  const apart = (p: { x: number; y: number }, k: KeepClear): boolean =>
    p.x + box.width / 2 <= k.x - k.r || p.x - box.width / 2 >= k.x + k.r || p.y + box.height <= k.y - k.r || p.y >= k.y + k.r;

  it('stays in the middle of the larger part next to the HUD when nothing is there', () => {
    const p = place(null);
    expect(p).toEqual({ x: 195, y: 376 });
    // A start line in another corner changes nothing.
    expect(place({ x: 60, y: 780, r: 50 })).toEqual(p);
  });

  it('goes away from the start line, but not on the HUD', () => {
    const start = { x: 200, y: 420, r: 100 };
    const p = place(start);
    expect(apart(p, start)).toBe(true);
    expect(p.y >= hud.y + size(hud.form).height || p.x - box.width / 2 >= hud.x + size(hud.form).width).toBe(true);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.y + box.height).toBeLessThanOrEqual(844);
  });

  it('stays next to the HUD on a phone that lies across', () => {
    const wide: HudPlacement = { form: 'wide', x: 10, y: 100, free: true };
    expect(place(null, wide, 844, 390)).toEqual({ x: 565, y: 105 });
    const start = { x: 600, y: 200, r: 100 };
    const p = place(start, wide, 844, 390);
    expect(apart(p, start)).toBe(true);
  });

  it('keeps the short guide of the first race on the screen', () => {
    const p = placeCountdown({ width: 360, height: 640, hud: { form: 'wide', x: 10, y: 400, free: true }, box: COUNTDOWN_GUIDE_SIZE, keepClear: { x: 60, y: 280, r: 110 } });
    expect(p.x - COUNTDOWN_GUIDE_SIZE.width / 2).toBeGreaterThanOrEqual(0);
    expect(p.x + COUNTDOWN_GUIDE_SIZE.width / 2).toBeLessThanOrEqual(360);
    expect(p.y + COUNTDOWN_GUIDE_SIZE.height).toBeLessThanOrEqual(640);
  });

  it('stays on a very small screen', () => {
    const p = place({ x: 90, y: 160, r: 80 }, hud, 180, 320);
    expect(p.x).toBe(90);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.y + box.height).toBeLessThanOrEqual(320);
  });
});
