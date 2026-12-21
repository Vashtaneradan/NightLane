import { seamsOf, type Box, type TileRect } from '../layout/layout.ts';
import { laneOffsets } from './lane.ts';
import { CROSSING_MIN_MM, EDGE_MARGIN_MM, MAX_CORNER_RADIUS_MM, MIN_LANE_RADIUS_MM, ROAD_GAP_MM, roadWidth, START_HALF_MM } from './lineTrack.ts';

/**
 * Size of the road at each zoom step and the area where its centerline can be
 * (KONZEPT.md, section 7.6). Used by both track generators: loopTrack.ts and
 * circuitTrack.ts.
 */

/** Zoom steps of the track, 1 = full size. A smaller track fits on more layouts. */
export const TRACK_SCALES: readonly number[] = [1, 0.85, 0.7, 0.6, 0.5];

/** Shortest part of the road on each device at full size, in mm. */
const VISIT_MM = 40;

/** The centerline may be this far outside the area, in mm (rounding of the layout). */
export const TOLERANCE_MM = 0.6;

/** Size of the road at one zoom step, all in world mm. */
export interface Road {
  scale: number;
  width: number;
  /** Smallest radius of the centerline, so that the inner lane keeps its smallest radius. */
  rMin: number;
  /** Largest radius of a corner. */
  rMax: number;
  /** Smallest distance between two grid lines: one U-turn. */
  pitch: number;
  /** Distance of the centerline to a free screen edge: margin and half the road. */
  inset: number;
  /** Smallest distance between two centerlines that are not neighbors on the track. */
  clear: number;
  /** Half of the start area along the road. */
  startHalf: number;
  /** Length of a lane crossing. */
  zone: number;
  /** Shortest part of the road on each device. */
  visit: number;
}

/** Size of the road for a number of lanes at a zoom step (KONZEPT.md, sections 4.3 and 7.6). */
export function roadFor(laneCount: number, scale: number): Road {
  const n = Math.max(1, laneCount);
  const width = roadWidth(laneCount) * scale;
  const inner = Math.max(...laneOffsets(n, width).map((o) => (o < 0 ? -o : o)));
  const rMin = Math.max(MIN_LANE_RADIUS_MM * scale + inner, width / 2 + 5 * scale);
  return {
    scale,
    width,
    rMin,
    rMax: Math.max(rMin, MAX_CORNER_RADIUS_MM * scale),
    pitch: 2 * rMin,
    inset: EDGE_MARGIN_MM * scale + width / 2,
    clear: width + ROAD_GAP_MM * scale,
    startHalf: START_HALF_MM * scale,
    zone: Math.max(CROSSING_MIN_MM * scale, 2.5 * (width - width / n)),
    visit: VISIT_MM * scale,
  };
}

/** Where the centerline can be: boxes on the screens and over the edges where two devices touch. */
export interface Area {
  boxes: Box[];
  screens: readonly TileRect[];
  /** The box of each screen, in the order of the screens. */
  bands: Box[];
  /** The boxes over the edges, and whether the road crosses the edge going east or west (true) or north or south. */
  bridges: Bridge[];
}

/** The box over the edge of two devices, with their places in the list of screens. */
export interface Bridge {
  a: number;
  b: number;
  box: Box;
  acrossX: boolean;
}

/** Why no track fits at a zoom step (see loopTrackProblem). */
export type LoopProblem =
  | { kind: 'small'; tile: number }
  | { kind: 'edge'; tiles: number[]; touch: { a: number; b: number; mm: number } | null };

/**
 * Area for the centerline at one zoom step, or the problem: a device without
 * room for the road, or a group of devices that the loop cannot enter and
 * leave. The loop crosses the edges around each group at least twice, and an
 * edge holds two roads only when it is at least one U-turn long.
 */
export function areaFor(tiles: readonly TileRect[], road: Road): Area | LoopProblem {
  const inset = road.inset;
  const bands = tiles.map((t) => ({ minX: t.x + inset, minY: t.y + inset, maxX: t.x + t.w - inset, maxY: t.y + t.h - inset }));
  const small = bands.findIndex((b) => b.maxX < b.minX || b.maxY < b.minY);
  if (small >= 0) return { kind: 'small', tile: (tiles[small] as TileRect).tile };
  const boxes: Box[] = [...bands];
  const bridges: Bridge[] = [];
  const index = new Map(tiles.map((t, i) => [t.tile, i]));
  // Roads that each edge can hold: 2 when it is one U-turn long, else 1.
  const links: { a: number; b: number; roads: number; mm: number }[] = [];
  for (const s of seamsOf(tiles)) {
    const ia = index.get(s.a) as number;
    const ib = index.get(s.b) as number;
    const a = tiles[ia] as TileRect;
    const b = tiles[ib] as TileRect;
    const acrossX = s.dir === 1 || s.dir === 3;
    let box: Box;
    if (acrossX) {
      const [west, east] = s.dir === 1 ? [a, b] : [b, a];
      box = { minX: west.x + west.w - inset, maxX: east.x + inset, minY: Math.min(s.y1, s.y2) + inset, maxY: Math.max(s.y1, s.y2) - inset };
    } else {
      const [south, north] = s.dir === 0 ? [a, b] : [b, a];
      box = { minX: Math.min(s.x1, s.x2) + inset, maxX: Math.max(s.x1, s.x2) - inset, minY: south.y + south.h - inset, maxY: north.y + inset };
    }
    const mm = Math.abs(s.x2 - s.x1) + Math.abs(s.y2 - s.y1);
    if (box.maxX < box.minX || box.maxY < box.minY) {
      links.push({ a: ia, b: ib, roads: 0, mm });
      continue;
    }
    boxes.push(box);
    bridges.push({ a: ia, b: ib, box, acrossX });
    const along = acrossX ? box.maxY - box.minY : box.maxX - box.minX;
    links.push({ a: ia, b: ib, roads: along >= road.pitch - 1e-6 ? 2 : 1, mm });
  }
  // Each group of devices (with device 0, the others are the rest) needs two roads over its edges.
  const n = tiles.length;
  for (let mask = 1; mask < 1 << n; mask += 2) {
    if (mask === (1 << n) - 1) continue;
    let roads = 0;
    let best: { a: number; b: number; mm: number } | null = null;
    for (const l of links) {
      if (((mask >> l.a) & 1) === ((mask >> l.b) & 1)) continue;
      roads += l.roads;
      if (!best || l.mm > best.mm) best = { a: (tiles[l.a] as TileRect).tile, b: (tiles[l.b] as TileRect).tile, mm: l.mm };
    }
    if (roads >= 2) continue;
    // The smaller side of the cut is the group that the loop cannot reach.
    const inside = tiles.filter((_, i) => ((mask >> i) & 1) === 1).map((t) => t.tile);
    const outside = tiles.filter((_, i) => ((mask >> i) & 1) === 0).map((t) => t.tile);
    return { kind: 'edge', tiles: inside.length <= outside.length ? inside : outside, touch: best };
  }
  return { boxes, screens: tiles, bands, bridges };
}

export function inArea(boxes: readonly Box[], x: number, y: number): boolean {
  for (const b of boxes) {
    if (x >= b.minX - TOLERANCE_MM && x <= b.maxX + TOLERANCE_MM && y >= b.minY - TOLERANCE_MM && y <= b.maxY + TOLERANCE_MM) return true;
  }
  return false;
}

/** True when the boxes cover the part of the line at `at` (x when vertical) from lo to hi. */
export function covered(boxes: readonly Box[], vertical: boolean, at: number, lo: number, hi: number): boolean {
  const spans: [number, number][] = [];
  for (const b of boxes) {
    const [a0, a1, s0, s1] = vertical ? [b.minX, b.maxX, b.minY, b.maxY] : [b.minY, b.maxY, b.minX, b.maxX];
    if (at >= a0 - TOLERANCE_MM && at <= a1 + TOLERANCE_MM) spans.push([s0, s1]);
  }
  spans.sort((p, q) => p[0] - q[0]);
  let reach = lo;
  for (const [s0, s1] of spans) {
    if (s0 > reach + TOLERANCE_MM) break;
    if (s1 > reach) reach = s1;
    if (reach >= hi - TOLERANCE_MM) return true;
  }
  return reach >= hi - TOLERANCE_MM;
}
