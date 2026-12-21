import { expect } from 'vitest';
import {
  buildLanes,
  cellsOf,
  centerlineLength,
  MIN_LANE_RADIUS_MM,
  ROAD_GAP_MM,
  totalTurn,
  TrackGeometry,
  trackScale,
  type TileRect,
  type TrackDef,
} from '../src/index.ts';

/** Screen and case of a device, in mm. */
export interface Device {
  w: number;
  h: number;
  bezel: number;
}
export const PHONE: Device = { w: 62.4, h: 135, bezel: 2.5 };
export const TABLET: Device = { w: 157.4, h: 226.6, bezel: 9.5 };
export const across = (d: Device): Device => ({ w: d.h, h: d.w, bezel: d.bezel });
export const caseW = (d: Device) => d.w + 2 * d.bezel;
export const caseH = (d: Device) => d.h + 2 * d.bezel;

/** A device whose case has its lower left corner at (x, y). */
export function at(tile: number, d: Device, x: number, y: number): TileRect {
  return { tile, x: x + d.bezel, y: y + d.bezel, w: d.w, h: d.h, rotation: 0, frameX: d.bezel, frameY: d.bezel };
}

function inside(t: TileRect, x: number, y: number, margin = 0): boolean {
  return x > t.x - margin && x < t.x + t.w + margin && y > t.y - margin && y < t.y + t.h + margin;
}

/** Smallest distance between two parts of the centerline that are not neighbors on the track, without the two diagonals of an X. */
function nearestParts(geo: TrackGeometry, track: TrackDef, clear: number): number {
  const total = centerlineLength(track);
  const points: { x: number; y: number; u: number; diagonal: boolean }[] = [];
  track.segments.forEach((seg, i) => {
    const n = Math.max(1, Math.ceil(seg.length / 3));
    for (let k = 0; k < n; k++) {
      const u = (seg.length * k) / n;
      points.push({ ...geo.centerPose(i, u), u: (geo.segStartU[i] as number) + u, diagonal: false });
    }
  });
  const crossing = track.crossing;
  if (crossing) {
    // The two roads of the X are near each other close to its middle.
    const mid = geo.centerPose(crossing.a, track.segments[crossing.a]!.length / 2);
    const radius = (1.05 * clear) / Math.min(crossing.sin < 0 ? -crossing.sin : crossing.sin, 0.8);
    for (const p of points) p.diagonal = Math.hypot(p.x - mid.x, p.y - mid.y) < radius;
  }
  let best = Infinity;
  points.forEach((p, i) => {
    for (const q of points.slice(i + 1)) {
      const along = Math.min(q.u - p.u, total - q.u + p.u);
      if (along < 1.75 * clear || (p.diagonal && q.diagonal)) continue;
      best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y));
    }
  });
  return best;
}

/** The rules of KONZEPT.md, section 7.6 for one track on its layout. */
export function checkTrack(track: TrackDef, tiles: readonly TileRect[], laneCount: number): void {
  const zoom = trackScale(track);
  expect(zoom).toBeGreaterThanOrEqual(0.5);
  expect(zoom).toBeLessThanOrEqual(1);
  // A closed loop: once around (360°), a figure eight 0°.
  expect(totalTurn(track)).toBeCloseTo(track.crossing ? 0 : 2 * Math.PI, 9);
  const geo = new TrackGeometry(track);
  const start = geo.segStartPose[0]!;
  expect(geo.endPose.x).toBeCloseTo(start.x, 6);
  expect(geo.endPose.y).toBeCloseTo(start.y, 6);
  // All lanes have the same length: two lane crossings, or the figure eight.
  const lanes = buildLanes(track, laneCount);
  for (const lane of lanes) expect(lane.length).toBeCloseTo(lanes[0]!.length, 6);
  if (!track.crossing) expect(track.laneSwaps?.length).toBe(2);
  // The road is on the screens and in the gaps between touching devices.
  const cells = cellsOf(tiles);
  for (const offset of [-track.width / 2, 0, track.width / 2]) {
    for (const p of geo.sampleOffsetLine(offset, 3)) expect(cells.some((c) => inside(c, p.x, p.y, 0.7))).toBe(true);
  }
  // The inner lane is never tighter than the smallest radius.
  for (const lane of lanes) for (const k of lane.curvature) if (k !== 0) expect(1 / Math.abs(k)).toBeGreaterThan(MIN_LANE_RADIUS_MM * zoom - 0.01);
  // Two parts of the road keep a gap, but not at the X of a figure eight.
  const clear = track.width + ROAD_GAP_MM * zoom;
  expect(nearestParts(geo, track, clear)).toBeGreaterThan(clear - 1);
  // Each device has a part of the road.
  const center = geo.sampleOffsetLine(0, 2);
  for (const t of tiles) expect(center.filter((p) => inside(t, p.x, p.y)).length).toBeGreaterThan(5);
  // Start line and the cars on it on one device.
  const grid = lanes.flatMap((l) => [geo.lanePose(l, 0), geo.lanePose(l, 6 * zoom), geo.lanePose(l, l.length - 6 * zoom)]);
  expect(tiles.some((t) => grid.every((p) => inside(t, p.x, p.y)))).toBe(true);
  // The X of a figure eight is on one device.
  if (track.crossing) {
    const seg = track.segments[track.crossing.b]!;
    const mid = geo.centerPose(track.crossing.b, seg.length / 2);
    expect(tiles.some((t) => inside(t, mid.x, mid.y))).toBe(true);
  }
}
