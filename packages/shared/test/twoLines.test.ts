import { describe, expect, it } from 'vitest';
import {
  buildLanes,
  cellsOf,
  DEFAULT_BEZEL_MM,
  layoutFor,
  planTrack,
  seamsOf,
  totalTurn,
  TrackGeometry,
  trackScale,
  twoLineLayout,
  freeTracks,
  type DeviceSetup,
} from '../src/index.ts';

const phone = (tile: number): DeviceSetup => ({ tile, rotation: 0, widthPx: 384, heightPx: 780, mmPerPx: 0.18 });
const tablet = (tile: number): DeviceSetup => ({ tile, rotation: 0, widthPx: 820, heightPx: 1180, mmPerPx: 0.192 });

describe('template "Zwei Linien"', () => {
  it('puts the first half of the tiles in the upper line and the rest below, with the frames between the screens', () => {
    const tiles = twoLineLayout([0, 1, 2, 3, 4].map(phone));
    expect(tiles.map((t) => [t.tile, t.y >= 0])).toEqual([
      [0, true],
      [1, true],
      [2, true],
      [3, false],
      [4, false],
    ]);
    expect(tiles[3]!.x).toBe(DEFAULT_BEZEL_MM);
    expect(tiles[3]!.y + tiles[3]!.h).toBe(-DEFAULT_BEZEL_MM);
    expect(tiles[0]!.y).toBe(DEFAULT_BEZEL_MM);
    // Seams: 0-1, 0-3, 1-2, 1-4, 3-4.
    expect(seamsOf(tiles).map((s) => [s.a, s.b, s.dir])).toEqual([
      [0, 1, 1],
      [0, 3, 2],
      [1, 2, 1],
      [1, 4, 2],
      [3, 4, 1],
    ]);
  });

  it('keeps "Eine Linie" as before', () => {
    const tiles = layoutFor('line', [0, 1, 2].map(phone));
    expect(tiles.every((t) => t.y < 0 && t.y + t.h > 0)).toBe(true);
    expect(seamsOf(tiles).map((s) => [s.a, s.b])).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });

  const setups: [string, DeviceSetup[]][] = [
    ['4 phones', [0, 1, 2, 3].map(phone)],
    ['5 phones', [0, 1, 2, 3, 4].map(phone)],
    ['6 phones', [0, 1, 2, 3, 4, 5].map(phone)],
    ['3 tablets', [0, 1, 2].map(tablet)],
    ['5 tablets', [0, 1, 2, 3, 4].map(tablet)],
  ];

  for (const [name, devices] of setups) {
    it(`gives closed tracks with equal lanes that go over each device (${name})`, () => {
      const tiles = twoLineLayout(devices);
      const n = devices.length;
      const tracks = freeTracks(tiles, n);
      expect(tracks.length).toBeGreaterThan(0);
      for (const track of tracks) {
        expect(totalTurn(track)).toBeCloseTo(2 * Math.PI, 9);
        expect(track.laneSwaps).toHaveLength(2);
        const lanes = buildLanes(track, n);
        for (const lane of lanes) expect(lane.length).toBeCloseTo(lanes[0]!.length, 6);
        const geo = new TrackGeometry(track);
        expect(geo.endPose.x).toBeCloseTo(geo.segStartPose[0]!.x, 6);
        expect(geo.endPose.y).toBeCloseTo(geo.segStartPose[0]!.y, 6);
        const points = geo.sampleOffsetLine(0, 4);
        // On a screen or in a gap between two devices, and over each device.
        const cells = cellsOf(tiles);
        for (const p of points) expect(cells.some((t) => p.x >= t.x && p.x <= t.x + t.w && p.y >= t.y && p.y <= t.y + t.h)).toBe(true);
        for (const t of tiles) expect(points.some((p) => p.x > t.x && p.x < t.x + t.w && p.y > t.y && p.y < t.y + t.h)).toBe(true);
        // Start line and the cars on it on one device.
        const start = lanes.flatMap((l) => [geo.lanePose(l, 0), geo.lanePose(l, 6), geo.lanePose(l, l.length - 6)]);
        expect(tiles.some((t) => start.every((p) => p.x > t.x && p.x < t.x + t.w && p.y > t.y && p.y < t.y + t.h))).toBe(true);
      }
    });
  }

  it('finds a smaller track for 3 phones (track generator, KONZEPT.md, section 7.6)', () => {
    const tiles = twoLineLayout([0, 1, 2].map(phone));
    const plan = planTrack('twoLines', tiles, 3);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(trackScale(plan.track)).toBeLessThan(1);
    const geo = new TrackGeometry(plan.track);
    const cells = cellsOf(tiles);
    for (const p of geo.sampleOffsetLine(0, 5)) expect(cells.some((t) => p.x >= t.x && p.x <= t.x + t.w && p.y >= t.y && p.y <= t.y + t.h)).toBe(true);
  });
});
