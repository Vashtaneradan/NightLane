import { describe, expect, it } from 'vitest';
import type { TileRect } from '@nightlane/shared';
import { edgeSpans, labelSpot } from './lobbyMap.ts';

function tile(i: number, x: number, y: number, w: number, h: number): TileRect {
  return { tile: i, x, y, w, h, rotation: 0 };
}

describe('edgeSpans', () => {
  // Tile 0 is 100 mm high. At its east side lie two devices: tile 1 above (50 mm), tile 2 below (40 mm).
  const two = [tile(0, 0, 0, 60, 100), tile(1, 60, 50, 80, 50), tile(2, 60, 0, 80, 40)];

  it('gives each of two devices at one edge its own part', () => {
    expect(edgeSpans(two, 0, 0)).toEqual([
      { edge: 'right', tile: 1, from: 0, to: 0.5 },
      { edge: 'right', tile: 2, from: 0.6, to: 1 },
    ]);
  });

  it('turns the parts with the screen', () => {
    // A quarter turn clockwise: the east side is at the bottom, north is on the right.
    const turned = edgeSpans(two, 0, 1);
    expect(turned.map((s) => [s.edge, s.tile])).toEqual([['bottom', 2], ['bottom', 1]]);
    expect(turned[0]!.from).toBeCloseTo(0, 9);
    expect(turned[0]!.to).toBeCloseTo(0.4, 9);
    expect(turned[1]!.from).toBeCloseTo(0.5, 9);
    expect(turned[1]!.to).toBeCloseTo(1, 9);
    expect(edgeSpans(two, 0, 2).map((s) => [s.edge, s.tile])).toEqual([['left', 2], ['left', 1]]);
    expect(edgeSpans(two, 0, 3).map((s) => [s.edge, s.tile])).toEqual([['top', 1], ['top', 2]]);
  });

  it('sees the same seam from the other device', () => {
    expect(edgeSpans(two, 1, 0)).toEqual([{ edge: 'left', tile: 0, from: 0, to: 1 }]);
  });

  it('covers only the part of the edge that touches', () => {
    const [span] = edgeSpans([tile(0, 0, 0, 60, 100), tile(1, 60, 25, 60, 100)], 0, 0);
    expect(span).toEqual({ edge: 'right', tile: 1, from: 0, to: 0.75 });
  });

  it('is empty without the own tile or without neighbors', () => {
    expect(edgeSpans(two, 7, 0)).toEqual([]);
    expect(edgeSpans([tile(0, 0, 0, 60, 100)], 0, 0)).toEqual([]);
  });
});

describe('labelSpot', () => {
  const box = { w: 40, h: 30 };

  it('stays in the middle when the road is far away', () => {
    expect(labelSpot({ x: 10, y: 20, w: 100, h: 200 }, box, [{ x: 500, y: 500 }], 20)).toEqual({ x: 60, y: 120 });
  });

  it('moves off a road through the middle and stays in the tile', () => {
    const road = Array.from({ length: 41 }, (_, k) => ({ x: k * 5, y: 100 }));
    const spot = labelSpot({ x: 0, y: 0, w: 100, h: 200 }, box, road, 20);
    expect(Math.abs(spot.y - 100) - box.h / 2 - 10).toBeGreaterThanOrEqual(0);
    expect(spot.y - box.h / 2).toBeGreaterThanOrEqual(0);
    expect(spot.y + box.h / 2).toBeLessThanOrEqual(200);
  });

  it('stays in the middle of a tile that is smaller than the label', () => {
    expect(labelSpot({ x: 0, y: 0, w: 30, h: 20 }, box, [{ x: 15, y: 10 }], 5)).toEqual({ x: 15, y: 10 });
  });
});
