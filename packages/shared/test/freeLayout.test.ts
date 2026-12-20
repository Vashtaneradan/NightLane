import { describe, expect, it } from 'vitest';
import {
  buildLanes,
  cellsOf,
  DEFAULT_BEZEL_MM,
  edgeDirection,
  freeLayout,
  freeTracks,
  nearestEdge,
  planTrack,
  seamsOf,
  TrackGeometry,
  totalTurn,
  type DeviceSetup,
  type EdgeLink,
  type EdgeTap,
  type Rotation,
  type TileRect,
} from '../src/index.ts';

const phone = (tile: number): DeviceSetup => ({ tile, rotation: 0, widthPx: 390, heightPx: 844, mmPerPx: 0.16 });
const tablet = (tile: number): DeviceSetup => ({ tile, rotation: 0, widthPx: 820, heightPx: 1180, mmPerPx: 0.192 });

/** A device as it lies on the table: rotation and the center of its screen in world mm. */
interface Truth {
  d: DeviceSetup;
  rotation: Rotation;
  cx: number;
  cy: number;
}

const TURN = [
  { c: 1, s: 0 },
  { c: 0, s: 1 },
  { c: -1, s: 0 },
  { c: 0, s: -1 },
] as const;

/** The pixel on the screen of a device under a world point (the inverse of the renderer transform). */
function toScreen(t: Truth, x: number, y: number): { x: number; y: number } {
  const px = (x - t.cx) / t.d.mmPerPx;
  const py = -(y - t.cy) / t.d.mmPerPx;
  const { c, s } = TURN[t.rotation];
  return { x: px * c - py * s + t.d.widthPx / 2, y: px * s + py * c + t.d.heightPx / 2 };
}

/** Two fingers side by side over the seam at world point (x, y), with a small error in px. */
function link(a: Truth, b: Truth, x: number, y: number, error = 0): EdgeLink {
  const tap = (t: Truth, e: number): EdgeTap => {
    const p = toScreen(t, x, y);
    const px = p.x + e;
    const py = p.y - e;
    return { tile: t.d.tile, edge: nearestEdge(px, py, t.d.widthPx, t.d.heightPx), x: px, y: py };
  };
  return { a: tap(a, error), b: tap(b, -error) };
}

/** Size of a device in world mm with its rotation. */
function size(t: Truth): { w: number; h: number } {
  const w = t.d.widthPx * t.d.mmPerPx;
  const h = t.d.heightPx * t.d.mmPerPx;
  return t.rotation % 2 === 0 ? { w, h } : { w: h, h: w };
}

/** Center of a tile. */
const center = (t: TileRect) => ({ x: t.x + t.w / 2, y: t.y + t.h / 2 });

describe('free layout from edge links', () => {
  it('finds the edge under a tap and the world direction of an edge', () => {
    expect(nearestEdge(200, 5, 390, 844)).toBe(0);
    expect(nearestEdge(385, 400, 390, 844)).toBe(1);
    expect(nearestEdge(200, 840, 390, 844)).toBe(2);
    expect(nearestEdge(3, 400, 390, 844)).toBe(3);
    // A device turned by a quarter turn clockwise: its top edge points west.
    expect(edgeDirection(1, 0)).toBe(3);
    expect(edgeDirection(3, 0)).toBe(1);
  });

  it('puts a device with the same orientation east of the first, frame to frame and aligned', () => {
    const [a, b] = [phone(0), phone(1)];
    // Right edge of a, left edge of b, the fingers a bit apart along the edge.
    const { tiles, loose } = freeLayout([a, b], [{ a: { tile: 0, edge: 1, x: 385, y: 400 }, b: { tile: 1, edge: 3, x: 6, y: 430 } }]);
    expect(loose).toEqual([]);
    const [ta, tb] = tiles as [TileRect, TileRect];
    expect(ta.rotation).toBe(0);
    expect(tb.rotation).toBe(0);
    expect(tb.x).toBeCloseTo(ta.x + ta.w + 2 * DEFAULT_BEZEL_MM, 9);
    // 30 px = 4.8 mm off: the layout aligns the two devices.
    expect(tb.y).toBeCloseTo(ta.y, 9);
    expect(seamsOf(tiles).map((s) => [s.a, s.b, s.dir])).toEqual([[0, 1, 1]]);
  });

  it('turns a device whose other edge touches', () => {
    // b lies across: its bottom edge touches the right edge of a.
    const { tiles } = freeLayout([phone(0), phone(1)], [{ a: { tile: 0, edge: 1, x: 390, y: 300 }, b: { tile: 1, edge: 2, x: 195, y: 844 } }]);
    const [ta, tb] = tiles as [TileRect, TileRect];
    expect(tb.rotation).toBe(3);
    // Now the long side of b goes east.
    expect(tb.w).toBeCloseTo(844 * 0.16, 9);
    expect(tb.x).toBeCloseTo(ta.x + ta.w + 2 * DEFAULT_BEZEL_MM, 9);
    // The finger on b was in the middle of its bottom edge, which is now its west edge.
    expect(center(tb).y).toBeCloseTo(ta.y + ta.h - 300 * 0.16, 9);
  });

  const arrangements: [string, Truth[], [number, number, number, number][]][] = [
    [
      'an L of three phones in three orientations',
      [
        { d: phone(0), rotation: 0, cx: 0, cy: 0 },
        { d: phone(1), rotation: 1, cx: 31.2 + 67.52 + 2 * DEFAULT_BEZEL_MM, cy: 67.52 - 31.2 },
        { d: phone(2), rotation: 2, cx: 0, cy: -135.04 - 2 * DEFAULT_BEZEL_MM },
      ],
      // Tap pairs: device a, device b, and the world point of the fingers.
      [
        [0, 1, 31.2 + DEFAULT_BEZEL_MM, 50],
        [0, 2, 10, -67.52 - DEFAULT_BEZEL_MM],
      ],
    ],
    [
      'a square of four tablets, two of them turned',
      [
        { d: tablet(0), rotation: 0, cx: 0, cy: 0 },
        { d: tablet(1), rotation: 2, cx: 157.44 + 2 * DEFAULT_BEZEL_MM, cy: 0 },
        { d: tablet(2), rotation: 0, cx: 0, cy: -226.56 - 2 * DEFAULT_BEZEL_MM },
        { d: tablet(3), rotation: 2, cx: 157.44 + 2 * DEFAULT_BEZEL_MM, cy: -226.56 - 2 * DEFAULT_BEZEL_MM },
      ],
      [
        [0, 1, 78.72 + DEFAULT_BEZEL_MM, 20],
        [0, 2, 0, -113.28 - DEFAULT_BEZEL_MM],
        [1, 3, 157.44 + 2 * DEFAULT_BEZEL_MM + 30, -113.28 - DEFAULT_BEZEL_MM],
      ],
    ],
  ];

  for (const [name, truth, taps] of arrangements) {
    it(`finds the arrangement on the table: ${name}`, () => {
      for (const error of [0, 25]) {
        const links = taps.map(([i, j, x, y]) => link(truth[i] as Truth, truth[j] as Truth, x, y, error));
        const { tiles, loose } = freeLayout(
          truth.map((t) => t.d),
          links,
        );
        expect(loose).toEqual([]);
        // The first device is at the origin with rotation 0, like the truth.
        tiles.forEach((tile, i) => {
          const t = truth[i] as Truth;
          expect(tile.rotation).toBe(t.rotation);
          expect(tile.w).toBeCloseTo(size(t).w, 6);
          expect(center(tile).x).toBeCloseTo(t.cx, 6);
          expect(center(tile).y).toBeCloseTo(t.cy, 6);
        });
      }
    });
  }

  it('uses the last link of a pair', () => {
    const first: EdgeLink = { a: { tile: 0, edge: 1, x: 390, y: 400 }, b: { tile: 1, edge: 3, x: 0, y: 400 } };
    const last: EdgeLink = { a: { tile: 1, edge: 0, x: 200, y: 0 }, b: { tile: 0, edge: 2, x: 200, y: 844 } };
    const { tiles } = freeLayout([phone(0), phone(1)], [first, last]);
    const [ta, tb] = tiles as [TileRect, TileRect];
    // Now b is under a.
    expect(tb.y + tb.h).toBeCloseTo(ta.y - 2 * DEFAULT_BEZEL_MM, 9);
    expect(tb.x).toBeCloseTo(ta.x, 9);
  });

  it('puts devices without a link east of the largest group', () => {
    const l: EdgeLink = { a: { tile: 1, edge: 1, x: 390, y: 400 }, b: { tile: 2, edge: 3, x: 0, y: 400 } };
    const { tiles, loose } = freeLayout([phone(0), phone(1), phone(2)], [l]);
    expect(loose).toEqual([0]);
    const [t0, t1, t2] = tiles as [TileRect, TileRect, TileRect];
    expect(t1.x).toBeCloseTo(-t1.w / 2, 9);
    expect(t2.x).toBeGreaterThan(t1.x);
    expect(t0.x).toBeGreaterThan(t2.x + t2.w);
    // Without a link, no seam to the loose device.
    expect(seamsOf(tiles).map((s) => [s.a, s.b])).toEqual([[1, 2]]);
  });

  it('gives closed tracks with equal lanes on an L of three tablets', () => {
    const truth: Truth[] = [
      { d: tablet(0), rotation: 0, cx: 0, cy: 0 },
      { d: tablet(1), rotation: 1, cx: 78.72 + 113.28 + 2 * DEFAULT_BEZEL_MM, cy: 113.28 - 78.72 },
      { d: tablet(2), rotation: 0, cx: 0, cy: -226.56 - 2 * DEFAULT_BEZEL_MM },
    ];
    const links = [link(truth[0]!, truth[1]!, 78.72 + DEFAULT_BEZEL_MM, 60, 10), link(truth[2]!, truth[0]!, 20, -113.28 - DEFAULT_BEZEL_MM, 10)];
    const { tiles } = freeLayout(
      truth.map((t) => t.d),
      links,
    );
    const tracks = freeTracks(tiles, 3);
    expect(tracks.length).toBeGreaterThan(0);
    for (const track of tracks) {
      expect(totalTurn(track)).toBeCloseTo(2 * Math.PI, 9);
      const lanes = buildLanes(track, 3);
      for (const lane of lanes) expect(lane.length).toBeCloseTo(lanes[0]!.length, 6);
      const geo = new TrackGeometry(track);
      expect(geo.endPose.x).toBeCloseTo(geo.segStartPose[0]!.x, 6);
      expect(geo.endPose.y).toBeCloseTo(geo.segStartPose[0]!.y, 6);
      const points = geo.sampleOffsetLine(0, 4);
      const cells = cellsOf(tiles);
      const near = 1e-6;
      for (const p of points) expect(cells.some((t) => p.x >= t.x - near && p.x <= t.x + t.w + near && p.y >= t.y - near && p.y <= t.y + t.h + near)).toBe(true);
      for (const t of tiles) expect(points.some((p) => p.x > t.x && p.x < t.x + t.w && p.y > t.y && p.y < t.y + t.h)).toBe(true);
    }
    expect(planTrack('free', tiles, 3).ok).toBe(true);
  });
});
