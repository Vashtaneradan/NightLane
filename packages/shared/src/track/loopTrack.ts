import { seamsOf, type Box, type TileRect } from '../layout/layout.ts';
import { laneOffsets } from './lane.ts';
import {
  crossings,
  CROSSING_MIN_MM,
  EDGE_MARGIN_MM,
  MAX_CORNER_RADIUS_MM,
  MIN_LANE_RADIUS_MM,
  NO_EIGHTS,
  ROAD_GAP_MM,
  roadWidth,
  START_HALF_MM,
  type EightKinds,
  type Part,
} from './lineTrack.ts';
import { arc, straight, trackScale, type Segment, type TrackDef } from './track.ts';

/**
 * Tracks for any layout of the devices (KONZEPT.md, section 7.6). The devices
 * can lie in any orientation: phones upright or across, tablets between them.
 * The track has no fixed pattern. It is the outline of a free area on a grid
 * that fits the devices:
 *
 * 1. Zoom: the track can be smaller (TRACK_SCALES). A narrower road with
 *    smaller curves fits on narrow devices and over short edges.
 * 2. Area: where the centerline can be. Each screen with a margin, and a
 *    bridge over each edge where two devices touch.
 * 3. Grid: lines at the edges of these boxes and between them. Two lines are
 *    at least one U-turn (2 × the smallest radius) apart, so each outline on
 *    the grid has room for its curves and keeps the gap between two roads.
 *    Each search picks other lines, so the shapes differ.
 * 4. Search: an area of grid cells grows and shrinks at random (threshold
 *    accepting). The score prefers a long outline in the area that goes over
 *    each device.
 * 5. Track: round corners (as large as the area allows), the start on one
 *    device, two lane crossings with half a turn between them. Two straights
 *    that face each other give a figure eight.
 * 6. Check: the road is on the screens or in a gap between two devices, two
 *    parts of the road keep the road gap, and each device has enough road.
 *
 * Only + - * / and Math.sqrt: the result is the same on every engine. The
 * random numbers come from a seed of the layout, so the same layout always
 * gives the same tracks.
 */

/** Zoom steps of the track, 1 = full size. A smaller track fits on more layouts. */
export const TRACK_SCALES: readonly number[] = [1, 0.85, 0.7, 0.6, 0.5];

/** Shortest part of the road on each device at full size, in mm. */
const VISIT_MM = 40;

/** A start area this far from the device edges is good enough, at full size, in mm. */
const MARGIN_GOOD_MM = 25;

/** Step between two points of the centerline for the checks, in mm. */
const STEP_MM = 2;

/** The centerline may be this far outside the area, in mm (rounding of the layout). */
const TOLERANCE_MM = 0.6;

/** Largest number of tracks for one layout. */
export const MAX_LOOP_TRACKS = 12;

/** Searches with other grid lines for each zoom step. */
const RESTARTS = 12;

/** Zoom steps after the first one that fits: smaller tracks give other shapes. */
const EXTRA_SCALES = 2;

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

// ------------------------------------------------------------------- area

/** Where the centerline can be: boxes on the screens and over the edges where two devices touch. */
interface Area {
  boxes: Box[];
  screens: readonly TileRect[];
  /** The box of each screen, in the order of the screens. */
  bands: Box[];
  /** The boxes over the edges, and whether the road crosses the edge going east or west (true) or north or south. */
  bridges: { box: Box; acrossX: boolean }[];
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
function areaFor(tiles: readonly TileRect[], road: Road): Area | LoopProblem {
  const inset = road.inset;
  const bands = tiles.map((t) => ({ minX: t.x + inset, minY: t.y + inset, maxX: t.x + t.w - inset, maxY: t.y + t.h - inset }));
  const small = bands.findIndex((b) => b.maxX < b.minX || b.maxY < b.minY);
  if (small >= 0) return { kind: 'small', tile: (tiles[small] as TileRect).tile };
  const boxes: Box[] = [...bands];
  const bridges: { box: Box; acrossX: boolean }[] = [];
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
    bridges.push({ box, acrossX });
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

function inArea(boxes: readonly Box[], x: number, y: number): boolean {
  for (const b of boxes) {
    if (x >= b.minX - TOLERANCE_MM && x <= b.maxX + TOLERANCE_MM && y >= b.minY - TOLERANCE_MM && y <= b.maxY + TOLERANCE_MM) return true;
  }
  return false;
}

/** True when the boxes cover the part of the line at `at` (x when vertical) from lo to hi. */
function covered(boxes: readonly Box[], vertical: boolean, at: number, lo: number, hi: number): boolean {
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

// ------------------------------------------------------------------- grid lines

/** A possible grid line: its position and how much it is wanted. */
interface Line {
  v: number;
  w: number;
}

/**
 * Lines for a range where the centerline can be: both ends, one curve radius
 * from each end (room for a curve that turns away from the end), one U-turn
 * from each end, and even steps between.
 */
function addLines(out: Line[], lo: number, hi: number, road: Road, w = 3): void {
  const pitch = road.pitch;
  out.push({ v: lo, w }, { v: hi, w });
  const span = hi - lo;
  if (span < pitch) {
    out.push({ v: (lo + hi) / 2, w: 2 });
    return;
  }
  out.push({ v: lo + road.rMin, w: 2.2 }, { v: hi - road.rMin, w: 2.2 });
  out.push({ v: lo + pitch, w: 2.4 }, { v: hi - pitch, w: 2.4 });
  const k = Math.floor(span / pitch);
  for (let j = 1; j < k; j++) out.push({ v: lo + (span * j) / k, w: 2 });
}

/** A range of one axis that wants `count` grid lines in it, at least one U-turn apart. */
interface Need {
  lo: number;
  hi: number;
  count: number;
}

function candidateLines(area: Area, road: Road): { xs: Line[]; ys: Line[]; xNeeds: Need[]; yNeeds: Need[] } {
  const xs: Line[] = [];
  const ys: Line[] = [];
  const xNeeds: Need[] = [];
  const yNeeds: Need[] = [];
  const need = (lo: number, hi: number): Need => ({ lo, hi, count: hi - lo >= road.pitch - 1e-6 ? 2 : 1 });
  for (const b of area.bands) {
    addLines(xs, b.minX, b.maxX, road);
    addLines(ys, b.minY, b.maxY, road);
    xNeeds.push(need(b.minX, b.maxX));
    yNeeds.push(need(b.minY, b.maxY));
  }
  // Bridges: lines along the edge where the road can cross it. Their ends are the most wanted lines.
  for (const { box, acrossX } of area.bridges) {
    if (acrossX) {
      addLines(ys, box.minY, box.maxY, road, 3.4);
      yNeeds.push(need(box.minY, box.maxY));
    } else {
      addLines(xs, box.minX, box.maxX, road, 3.4);
      xNeeds.push(need(box.minX, box.maxX));
    }
  }
  return { xs: merged(xs), ys: merged(ys), xNeeds, yNeeds };
}

function merged(lines: Line[]): Line[] {
  const out: Line[] = [];
  for (const l of [...lines].sort((a, b) => a.v - b.v)) {
    const last = out[out.length - 1];
    if (last && l.v - last.v < 0.05) last.w = Math.max(last.w, l.w);
    else out.push({ ...l });
  }
  return out;
}

/**
 * Grid lines at least one U-turn apart. First each need in a random order
 * gets its lines (so the road can cross each edge between two devices), then
 * the most wanted lines with some chance.
 */
function pickLines(lines: readonly Line[], needs: readonly Need[], pitch: number, jitter: number, rand: () => number): number[] {
  const out: number[] = [];
  const fits = (v: number) => out.every((o) => (o > v ? o - v : v - o) >= pitch - 1e-6);
  const keyed = lines.map((l) => ({ v: l.v, key: l.w + jitter * rand() })).sort((a, b) => b.key - a.key);
  const order = needs.map((n) => ({ n, key: rand() })).sort((a, b) => a.key - b.key);
  for (const { n } of order) {
    let have = out.filter((v) => v >= n.lo - 1e-6 && v <= n.hi + 1e-6).length;
    for (const l of keyed) {
      if (have >= n.count) break;
      if (l.v < n.lo - 1e-6 || l.v > n.hi + 1e-6 || !fits(l.v)) continue;
      out.push(l.v);
      have++;
    }
  }
  for (const l of keyed) if (fits(l.v)) out.push(l.v);
  return out.sort((a, b) => a - b);
}

// ------------------------------------------------------------------- search

/** Unit vectors of the grid directions: 0 = east, 1 = north, 2 = west, 3 = south. */
const DIR = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
] as const;

interface Weights {
  /** Cost of each corner, in mm of road. */
  corner: number;
  /** Highest threshold for a worse step at the start of the search, in mm. */
  heat: number;
  iterations: number;
}

/**
 * An area of grid cells and its outline. The outline is the track before the
 * corners are round. Grid points are (i, j) with i from 0 to cols and j from 0
 * to rows, index i · (rows + 1) + j.
 */
class Search {
  readonly cols: number;
  readonly rows: number;
  readonly cells: Uint8Array;
  private size = 0;
  /** In-area flag and length of each unit edge. Horizontal edge (i, j) has index j · cols + i, vertical edge i · rows + j. */
  private readonly hIn: Uint8Array;
  private readonly vIn: Uint8Array;
  /** Length of the unit edges on each device band: [edge · devices + device]. */
  private readonly hDev: Float64Array;
  private readonly vDev: Float64Array;
  /** Corner check: −1 unknown, 0 the smallest curve leaves the area, 1 fits. [point · 8 + direction in · 2 + right]. */
  private readonly arcs: Int8Array;
  private readonly next: Int32Array;
  private readonly nextDir: Int8Array;
  /** Outline: start point and direction of each unit step, two buffers. */
  private stepPoint: Int32Array;
  private stepDir: Int8Array;
  private tmpPoint: Int32Array;
  private tmpDir: Int8Array;
  steps = 0;
  private readonly devLen: Float64Array;

  constructor(
    readonly xs: readonly number[],
    readonly ys: readonly number[],
    private readonly area: Area,
    private readonly road: Road,
  ) {
    const cols = xs.length - 1;
    const rows = ys.length - 1;
    this.cols = cols;
    this.rows = rows;
    this.cells = new Uint8Array(cols * rows);
    const devs = area.bands.length;
    this.hIn = new Uint8Array(cols * (rows + 1));
    this.vIn = new Uint8Array((cols + 1) * rows);
    this.hDev = new Float64Array(cols * (rows + 1) * devs);
    this.vDev = new Float64Array((cols + 1) * rows * devs);
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i < cols; i++) {
        const e = j * cols + i;
        const y = ys[j] as number;
        const x0 = xs[i] as number;
        const x1 = xs[i + 1] as number;
        this.hIn[e] = covered(area.boxes, false, y, x0, x1) ? 1 : 0;
        area.bands.forEach((b, d) => {
          if (y >= b.minY - TOLERANCE_MM && y <= b.maxY + TOLERANCE_MM) this.hDev[e * devs + d] = Math.max(0, Math.min(x1, b.maxX) - Math.max(x0, b.minX));
        });
      }
    }
    for (let i = 0; i <= cols; i++) {
      for (let j = 0; j < rows; j++) {
        const e = i * rows + j;
        const x = xs[i] as number;
        const y0 = ys[j] as number;
        const y1 = ys[j + 1] as number;
        this.vIn[e] = covered(area.boxes, true, x, y0, y1) ? 1 : 0;
        area.bands.forEach((b, d) => {
          if (x >= b.minX - TOLERANCE_MM && x <= b.maxX + TOLERANCE_MM) this.vDev[e * devs + d] = Math.max(0, Math.min(y1, b.maxY) - Math.max(y0, b.minY));
        });
      }
    }
    const points = (cols + 1) * (rows + 1);
    this.arcs = new Int8Array(points * 8).fill(-1);
    this.next = new Int32Array(points);
    this.nextDir = new Int8Array(points);
    const most = 4 * cols * rows + 4;
    this.stepPoint = new Int32Array(most);
    this.stepDir = new Int8Array(most);
    this.tmpPoint = new Int32Array(most);
    this.tmpDir = new Int8Array(most);
    this.devLen = new Float64Array(devs);
  }

  private has(i: number, j: number): boolean {
    return i >= 0 && j >= 0 && i < this.cols && j < this.rows && this.cells[i * this.rows + j] === 1;
  }

  /**
   * Outline of the cells, counterclockwise (the area on the left), into the
   * second buffer. Returns the number of unit steps, or −1 when the outline
   * is not one simple loop (a hole, two parts, or two cells that touch only at a corner).
   */
  private trace(): number {
    const { cols, rows, next, nextDir } = this;
    next.fill(-1);
    const R = rows + 1;
    let total = 0;
    let first = -1;
    const link = (from: number, to: number, d: number): boolean => {
      if (next[from] !== -1) return false;
      next[from] = to;
      nextDir[from] = d;
      total++;
      if (first < 0) first = from;
      return true;
    };
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        if (this.cells[i * rows + j] !== 1) continue;
        if (!this.has(i, j - 1) && !link(i * R + j, (i + 1) * R + j, 0)) return -1;
        if (!this.has(i + 1, j) && !link((i + 1) * R + j, (i + 1) * R + j + 1, 1)) return -1;
        if (!this.has(i, j + 1) && !link((i + 1) * R + j + 1, i * R + j + 1, 2)) return -1;
        if (!this.has(i - 1, j) && !link(i * R + j + 1, i * R + j, 3)) return -1;
      }
    }
    if (first < 0) return -1;
    let p = first;
    for (let k = 0; k < total; k++) {
      this.tmpPoint[k] = p;
      this.tmpDir[k] = nextDir[p] as number;
      p = next[p] as number;
      if (p === first && k + 1 < total) return -1;
    }
    return p === first ? total : -1;
  }

  private swap(): void {
    [this.stepPoint, this.tmpPoint] = [this.tmpPoint, this.stepPoint];
    [this.stepDir, this.tmpDir] = [this.tmpDir, this.stepDir];
  }

  /** True when the smallest curve at a corner of the outline stays in the area. */
  private arcFits(p: number, dirIn: number, right: boolean): boolean {
    const key = p * 8 + dirIn * 2 + (right ? 1 : 0);
    const known = this.arcs[key] as number;
    if (known >= 0) return known === 1;
    const R = this.rows + 1;
    const x = this.xs[Math.floor(p / R)] as number;
    const y = this.ys[p % R] as number;
    const dirOut = (dirIn + (right ? 3 : 1)) % 4;
    const ok = cornerFits(this.area.boxes, x, y, dirIn, dirOut, this.road.rMin);
    this.arcs[key] = ok ? 1 : 0;
    return ok;
  }

  /** Score of the outline in the second buffer (tmp = true) or the first. */
  private score(steps: number, tmp: boolean, w: Weights): { value: number; feasible: boolean } {
    const points = tmp ? this.tmpPoint : this.stepPoint;
    const dirs = tmp ? this.tmpDir : this.stepDir;
    const { cols, rows, xs, ys } = this;
    const R = rows + 1;
    const devs = this.area.bands.length;
    const devLen = this.devLen.fill(0);
    let inLen = 0;
    let outLen = 0;
    let corners = 0;
    let badArcs = 0;
    for (let k = 0; k < steps; k++) {
      const p = points[k] as number;
      const d = dirs[k] as number;
      const i = Math.floor(p / R);
      const j = p - i * R;
      let len: number;
      let ok: number;
      let base: number;
      let lens: Float64Array;
      if (d === 0 || d === 2) {
        const ii = d === 0 ? i : i - 1;
        const e = j * cols + ii;
        len = (xs[ii + 1] as number) - (xs[ii] as number);
        ok = this.hIn[e] as number;
        base = e * devs;
        lens = this.hDev;
      } else {
        const jj = d === 1 ? j : j - 1;
        const e = i * rows + jj;
        len = (ys[jj + 1] as number) - (ys[jj] as number);
        ok = this.vIn[e] as number;
        base = e * devs;
        lens = this.vDev;
      }
      if (ok === 1) {
        inLen += len;
        for (let q = 0; q < devs; q++) devLen[q] = (devLen[q] as number) + (lens[base + q] as number);
      } else {
        outLen += len;
      }
      const prev = dirs[(k + steps - 1) % steps] as number;
      if (prev !== d) {
        corners++;
        if (!this.arcFits(p, prev, (d - prev + 4) % 4 === 3)) badArcs++;
      }
    }
    let missing = 0;
    for (let q = 0; q < devs; q++) missing += Math.max(0, this.road.visit - (devLen[q] as number));
    const value = inLen - 3 * outLen - 6 * missing - w.corner * corners - 2 * this.road.pitch * badArcs;
    return { value, feasible: outLen === 0 && missing === 0 && badArcs === 0 };
  }

  /**
   * Threshold accepting: a step that makes the score worse by less than a
   * random part of the threshold is taken. The threshold falls to 0.
   * Returns the best areas that fit, the best first.
   */
  run(w: Weights, rand: () => number): Uint8Array[] {
    const { cols, rows } = this;
    if (cols < 1 || rows < 1) return [];
    this.cells.fill(0);
    this.cells[Math.floor(rand() * cols) * rows + Math.floor(rand() * rows)] = 1;
    this.size = 1;
    this.steps = this.trace();
    this.swap();
    let current = this.score(this.steps, false, w);
    // The best area of each quarter of the search: they differ more than the last few steps.
    const found: { value: number; quarter: number; cells: Uint8Array }[] = [];
    const R = rows + 1;
    for (let it = 0; it < w.iterations; it++) {
      const threshold = w.heat * (1 - it / w.iterations);
      const k = Math.floor(rand() * this.steps);
      const p = this.stepPoint[k] as number;
      const d = this.stepDir[k] as number;
      const i = Math.floor(p / R);
      const j = p - i * R;
      // The cell on the left of the step is in the area, the cell on the right is not.
      const inside = d === 0 ? [i, j] : d === 1 ? [i - 1, j] : d === 2 ? [i - 1, j - 1] : [i, j - 1];
      const outside = d === 0 ? [i, j - 1] : d === 1 ? [i, j] : d === 2 ? [i - 1, j] : [i - 1, j - 1];
      const remove = this.size > 1 && rand() < 0.5;
      const [ci, cj] = (remove ? inside : outside) as [number, number];
      if (ci < 0 || cj < 0 || ci >= cols || cj >= rows) continue;
      const c = ci * rows + cj;
      this.cells[c] = remove ? 0 : 1;
      const steps = this.trace();
      if (steps < 0) {
        this.cells[c] = remove ? 1 : 0;
        continue;
      }
      const next = this.score(steps, true, w);
      if (next.value < current.value - threshold * rand()) {
        this.cells[c] = remove ? 1 : 0;
        continue;
      }
      this.size += remove ? -1 : 1;
      this.steps = steps;
      this.swap();
      current = next;
      if (current.feasible) {
        const quarter = Math.floor((4 * it) / w.iterations);
        const last = found[found.length - 1];
        if (!last || last.quarter !== quarter) found.push({ value: current.value, quarter, cells: this.cells.slice() });
        else if (current.value > last.value) {
          last.value = current.value;
          last.cells = this.cells.slice();
        }
      }
    }
    return found.sort((a, b) => b.value - a.value).map((f) => f.cells);
  }

  /** Corners of the outline of the given cells, counterclockwise. null when it is not one loop. */
  polygon(cells: Uint8Array): Polygon | null {
    this.cells.set(cells);
    const steps = this.trace();
    if (steps < 4) return null;
    const R = this.rows + 1;
    // Start at a corner.
    let k0 = 0;
    while (k0 < steps && this.tmpDir[k0] === this.tmpDir[(k0 + steps - 1) % steps]) k0++;
    if (k0 === steps) return null;
    const px: number[] = [];
    const py: number[] = [];
    const dir: number[] = [];
    for (let q = 0; q < steps; q++) {
      const k = (k0 + q) % steps;
      const d = this.tmpDir[k] as number;
      if (q > 0 && d === dir[dir.length - 1]) continue;
      const p = this.tmpPoint[k] as number;
      px.push(this.xs[Math.floor(p / R)] as number);
      py.push(this.ys[p % R] as number);
      dir.push(d);
    }
    const n = px.length;
    const len = px.map((x, k) => {
      const q = (k + 1) % n;
      return Math.abs((px[q] as number) - x) + Math.abs((py[q] as number) - (py[k] as number));
    });
    return { x: px, y: py, dir, len };
  }
}

/** Corners of a loop with straight edges along the axes, counterclockwise. Edge k goes from corner k to corner k + 1. */
interface Polygon {
  x: number[];
  y: number[];
  dir: number[];
  len: number[];
}

/** cos and sin of a turn, and tan of half the turn. */
const TURNS: Readonly<Record<number, { cos: number; sin: number; tanHalf: number }>> = {
  90: { cos: 0, sin: 1, tanHalf: 1 },
  60: { cos: 0.5, sin: Math.sqrt(3) / 2, tanHalf: 1 / Math.sqrt(3) },
  45: { cos: Math.sqrt(0.5), sin: Math.sqrt(0.5), tanHalf: Math.sqrt(2) - 1 },
};

/** True when a quarter curve of radius r at a corner (x, y) of the outline stays in the area. */
function cornerFits(boxes: readonly Box[], x: number, y: number, dirIn: number, dirOut: number, r: number): boolean {
  const u = DIR[dirIn] as { x: number; y: number };
  const v = DIR[dirOut] as { x: number; y: number };
  // The curve goes from (x, y) − r·u to (x, y) + r·v around the center (x, y) − r·u + r·v.
  const cx = x - r * u.x + r * v.x;
  const cy = y - r * u.y + r * v.y;
  for (let q = 0; q <= 6; q++) {
    const t = q / 6;
    const c = (1 - t * t) / (1 + t * t);
    const s = (2 * t) / (1 + t * t);
    if (!inArea(boxes, cx + r * (-c * v.x + s * u.x), cy + r * (-c * v.y + s * u.y))) return false;
  }
  return true;
}

// ------------------------------------------------------------------- course

/** A straight (sign 0) or a curve of a loop, before it is a track. */
interface Piece {
  length: number;
  /** Radius of a curve, 0 on a straight. */
  r: number;
  /** Turn of a curve in degrees: 90, 60 or 45. */
  deg: number;
  /** +1 turns left, −1 turns right, 0 is a straight. */
  sign: number;
  /** Part of the X of a figure eight: 1 = a bend, 2 = a diagonal. */
  x?: number;
}

interface Pose {
  x: number;
  y: number;
  hx: number;
  hy: number;
}

interface Sample {
  x: number;
  y: number;
  /** Distance along the centerline from the start. */
  s: number;
  piece: number;
}

const line = (length: number): Piece => ({ length, r: 0, deg: 0, sign: 0 });
const curve = (r: number, deg: number, sign: number, x?: number): Piece => {
  const p: Piece = { length: (r * deg * Math.PI) / 180, r, deg, sign };
  if (x !== undefined) p.x = x;
  return p;
};

/** Points along the pieces, about every STEP_MM, and the pose at the start of each piece. */
function trace(pieces: readonly Piece[], start: Pose): { samples: Sample[]; starts: Pose[]; end: Pose; total: number } {
  const samples: Sample[] = [];
  const starts: Pose[] = [];
  let pose = { ...start };
  let s = 0;
  pieces.forEach((p, k) => {
    starts.push(pose);
    if (p.sign === 0) {
      const n = Math.max(1, Math.ceil(p.length / STEP_MM));
      for (let q = 0; q < n; q++) {
        const a = (p.length * q) / n;
        samples.push({ x: pose.x + pose.hx * a, y: pose.y + pose.hy * a, s: s + a, piece: k });
      }
      pose = { x: pose.x + pose.hx * p.length, y: pose.y + pose.hy * p.length, hx: pose.hx, hy: pose.hy };
    } else {
      const t = TURNS[p.deg] as { cos: number; sin: number };
      const sg = p.sign;
      const cx = pose.x - sg * p.r * pose.hy;
      const cy = pose.y + sg * p.r * pose.hx;
      const vx = pose.x - cx;
      const vy = pose.y - cy;
      // Small equal turns: halve the angle until a step is short enough.
      let c = t.cos;
      let sn = t.sin;
      let n = 1;
      while ((p.length / n > STEP_MM || n < 4) && n < 256) {
        const ch = Math.sqrt((1 + c) / 2);
        sn = sn / (2 * ch);
        c = ch;
        n *= 2;
      }
      let rx = vx;
      let ry = vy;
      for (let q = 0; q < n; q++) {
        samples.push({ x: cx + rx, y: cy + ry, s: s + (p.length * q) / n, piece: k });
        const nx = rx * c - sg * ry * sn;
        ry = sg * rx * sn + ry * c;
        rx = nx;
      }
      // The end pose from the exact turn.
      const ex = vx * t.cos - sg * vy * t.sin;
      const ey = sg * vx * t.sin + vy * t.cos;
      pose = {
        x: cx + ex,
        y: cy + ey,
        hx: pose.hx * t.cos - sg * pose.hy * t.sin,
        hy: sg * pose.hx * t.sin + pose.hy * t.cos,
      };
    }
    s += p.length;
  });
  return { samples, starts, end: pose, total: s };
}

/**
 * Check the centerline: on the area, at least road.visit on each screen, and
 * two parts of the road that are far apart along the track keep the road gap.
 * Points of the X of a figure eight near its middle may come nearer.
 */
function roadFits(samples: readonly Sample[], total: number, pieces: readonly Piece[], area: Area, road: Road, xMid?: { x: number; y: number; rho: number }): boolean {
  for (const p of samples) if (!inArea(area.boxes, p.x, p.y)) return false;
  const each = total / Math.max(1, samples.length);
  for (const t of area.screens) {
    let n = 0;
    for (const p of samples) if (p.x > t.x && p.x < t.x + t.w && p.y > t.y && p.y < t.y + t.h) n++;
    if (n * each < road.visit) return false;
  }
  const clear = road.clear - 0.5;
  const near = 1.7 * road.clear;
  const cell = road.clear;
  const grid = new Map<number, number[]>();
  const key = (x: number, y: number) => (Math.floor(x / cell) + 4096) * 8192 + Math.floor(y / cell) + 4096;
  samples.forEach((p, i) => {
    const k = key(p.x, p.y);
    const list = grid.get(k);
    if (list) list.push(i);
    else grid.set(k, [i]);
  });
  const inX = (p: Sample): boolean => {
    if (!xMid || !(pieces[p.piece] as Piece).x) return false;
    const dx = p.x - xMid.x;
    const dy = p.y - xMid.y;
    return dx * dx + dy * dy < xMid.rho * xMid.rho;
  };
  for (let i = 0; i < samples.length; i++) {
    const p = samples[i] as Sample;
    const gx = Math.floor(p.x / cell) + 4096;
    const gy = Math.floor(p.y / cell) + 4096;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const list = grid.get((gx + ox) * 8192 + gy + oy);
        if (!list) continue;
        for (const j of list) {
          if (j <= i) continue;
          const q = samples[j] as Sample;
          const ds = q.s - p.s;
          if ((ds < total - ds ? ds : total - ds) < near) continue;
          const dx = p.x - q.x;
          const dy = p.y - q.y;
          if (dx * dx + dy * dy >= clear * clear) continue;
          if (inX(p) && inX(q)) continue;
          return false;
        }
      }
    }
  }
  return true;
}

/** Radius of each corner: as large as the edges and the area allow, from road.rMax down to road.rMin. */
function cornerRadii(poly: Polygon, area: Area, road: Road): number[] {
  const n = poly.x.length;
  return poly.x.map((x, k) => {
    const before = poly.len[(k + n - 1) % n] as number;
    const after = poly.len[k] as number;
    const hi = Math.min(road.rMax, before / 2, after / 2);
    const dirIn = poly.dir[(k + n - 1) % n] as number;
    const dirOut = poly.dir[k] as number;
    for (let r = hi; r > road.rMin; r -= 2) if (cornerFits(area.boxes, x, poly.y[k] as number, dirIn, dirOut, r)) return r;
    return road.rMin;
  });
}

/** Turn at corner k: +1 left, −1 right. */
function turnAt(poly: Polygon, k: number): number {
  const n = poly.dir.length;
  return ((poly.dir[k] as number) - (poly.dir[(k + n - 1) % n] as number) + 4) % 4 === 1 ? 1 : -1;
}

/** Straight part of edge k: its length without the curves at both ends. */
function edgeStraight(poly: Polygon, radii: readonly number[], k: number): number {
  const n = poly.len.length;
  return (poly.len[k] as number) - (radii[k] as number) - (radii[(k + 1) % n] as number);
}

/** The loop along the polygon, from the end of the curve at corner 0. */
function loopPieces(poly: Polygon, radii: readonly number[]): { pieces: Piece[]; start: Pose } {
  const n = poly.x.length;
  const pieces: Piece[] = [];
  for (let k = 0; k < n; k++) {
    pieces.push(line(edgeStraight(poly, radii, k)));
    const c = (k + 1) % n;
    pieces.push(curve(radii[c] as number, 90, turnAt(poly, c)));
  }
  const d = DIR[poly.dir[0] as number] as { x: number; y: number };
  const r0 = radii[0] as number;
  return { pieces, start: { x: (poly.x[0] as number) + d.x * r0, y: (poly.y[0] as number) + d.y * r0, hx: d.x, hy: d.y } };
}

/** Distance from the start area (start line and cars) to the edges of the best screen. < 0 when it is not on one screen. */
function startMargin(area: Area, road: Road, x: number, y: number, hx: number, hy: number): number {
  let best = -1;
  for (const t of area.screens) {
    let m = Infinity;
    for (const along of [-1, 1]) {
      for (const across of [-1, 1]) {
        const cx = x + along * road.startHalf * hx - (across * road.width * hy) / 2;
        const cy = y + along * road.startHalf * hy + (across * road.width * hx) / 2;
        m = Math.min(m, cx - t.x, t.x + t.w - cx, cy - t.y, t.y + t.h - cy);
      }
    }
    if (m > best) best = m;
  }
  return best;
}

/** Places for the start on the straights along the axes, the best first: far from the device edges, then near the middle of a long straight. */
function startPlaces(pieces: readonly Piece[], starts: readonly Pose[], area: Area, road: Road): { piece: number; at: number }[] {
  const out: { piece: number; at: number; score: number }[] = [];
  const good = MARGIN_GOOD_MM * road.scale;
  pieces.forEach((p, k) => {
    if (p.sign !== 0 || p.x) return;
    const pose = starts[k] as Pose;
    if (Math.abs(pose.hx) > 1e-9 && Math.abs(pose.hy) > 1e-9) return;
    for (let at = road.startHalf; at <= p.length - road.startHalf; at += 2) {
      const m = startMargin(area, road, pose.x + pose.hx * at, pose.y + pose.hy * at, pose.hx, pose.hy);
      if (m < 1) continue;
      out.push({ piece: k, at, score: Math.min(m, good) * 1000 + p.length - Math.abs(at - p.length / 2) });
    }
  });
  out.sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  const picked: { piece: number; at: number }[] = [];
  for (const c of out) {
    const key = `${c.piece}:${Math.round(c.at / 20)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(c);
    if (picked.length >= 8) break;
  }
  return picked;
}

/** The pieces from a place on piece k: the rest of piece k first, the part of piece k before the place last. */
function fromPlace(pieces: readonly Piece[], k: number, at: number): Piece[] {
  const p = pieces[k] as Piece;
  return [{ ...p, length: p.length - at }, ...pieces.slice(k + 1), ...pieces.slice(0, k), { ...p, length: at }].filter((q) => q.length > 1e-9);
}

function heading(pose: Pose): number {
  if (pose.hx > 0.5) return 0;
  if (pose.hy > 0.5) return Math.PI / 2;
  if (pose.hx < -0.5) return Math.PI;
  return (3 * Math.PI) / 2;
}

const toSegment = (p: Piece): Segment => (p.sign === 0 ? straight(p.length) : arc(p.r, p.deg, p.sign > 0 ? 'left' : 'right'));

/** A track around the loop with two lane crossings (KONZEPT.md, section 4.4). null when no start or no crossings fit. */
function loopTrack(pieces: readonly Piece[], starts: readonly Pose[], area: Area, road: Road, id: string, name: string): TrackDef | null {
  for (const place of startPlaces(pieces, starts, area, road)) {
    const from = fromPlace(pieces, place.piece, place.at);
    // The first straight after the start has no crossing: the cars leave the start side by side.
    const parts: Part[] = from.map((p, i) => ({ seg: toSegment(p), cand: p.sign === 0 && i > 0 }));
    const shape = crossings(parts, road.zone);
    if (!shape) continue;
    const pose = starts[place.piece] as Pose;
    const track: TrackDef = {
      id,
      name,
      width: road.width,
      segments: shape.segments,
      laneSwaps: shape.swaps,
      origin: { x: pose.x + pose.hx * place.at, y: pose.y + pose.hy * place.at, heading: heading(pose) },
    };
    return road.scale === 1 ? track : { ...track, scale: road.scale };
  }
  return null;
}

// ------------------------------------------------------------------- figure eight

/** Bends of the diagonals of an X: the crossing angle is 180° − 2 · bend. */
const BENDS = [45, 60] as const;

interface Waist {
  i: number;
  j: number;
  /** Along edge i: the part where both straights face each other. */
  lo: number;
  hi: number;
  /** Distance between the two straights. */
  height: number;
  balance: number;
}

/**
 * Two straights that face each other over the inside of the loop: edge i and
 * edge j run in opposite directions and nothing is between them.
 */
function waists(poly: Polygon, radii: readonly number[], road: Road): Waist[] {
  const n = poly.x.length;
  const out: Waist[] = [];
  const total = poly.len.reduce((a, b) => a + b, 0);
  for (let i = 0; i < n; i++) {
    const di = poly.dir[i] as number;
    const u = DIR[di] as { x: number; y: number };
    const nx = -u.y;
    const ny = u.x;
    const ax = poly.x[i] as number;
    const ay = poly.y[i] as number;
    const along = (x: number, y: number) => (x - ax) * u.x + (y - ay) * u.y;
    const across = (x: number, y: number) => (x - ax) * nx + (y - ay) * ny;
    const a0 = radii[i] as number;
    const a1 = (poly.len[i] as number) - (radii[(i + 1) % n] as number);
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if ((poly.dir[j] as number) !== (di + 2) % 4) continue;
      const bx = poly.x[j] as number;
      const by = poly.y[j] as number;
      const height = across(bx, by);
      if (height < road.pitch - 1e-6) continue;
      // Edge j runs back: from along(bx) down to along(bx) − len.
      const b0 = along(bx, by) - (radii[j] as number);
      const b1 = along(bx, by) - (poly.len[j] as number) + (radii[(j + 1) % n] as number);
      const lo = Math.max(a0, b1);
      const hi = Math.min(a1, b0);
      if (hi - lo < 4 * road.rMin) continue;
      // Nothing else in the strip between the two straights.
      let free = true;
      for (let k = 0; k < n && free; k++) {
        if (k === i || k === j) continue;
        const q = (k + 1) % n;
        const p0 = along(poly.x[k] as number, poly.y[k] as number);
        const p1 = along(poly.x[q] as number, poly.y[q] as number);
        const h0 = across(poly.x[k] as number, poly.y[k] as number);
        const h1 = across(poly.x[q] as number, poly.y[q] as number);
        if (Math.max(p0, p1) > lo && Math.min(p0, p1) < hi && Math.max(h0, h1) > 1e-6 && Math.min(h0, h1) < height - 1e-6) free = false;
      }
      if (!free) continue;
      let lobe = 0;
      for (let k = i + 1; k < j; k++) lobe += poly.len[k] as number;
      const balance = Math.min(lobe, total - lobe) / Math.max(lobe, total - lobe);
      out.push({ i, j, lo, hi, height, balance });
    }
  }
  return out.sort((a, b) => b.balance * (b.hi - b.lo) - a.balance * (a.hi - a.lo));
}

/**
 * Figure eight from a waist (KONZEPT.md, section 7.5): the two straights
 * cross in an X. The loop between edge i and edge j runs backwards, so it
 * turns the other way and the total turn is 0. All lanes have the same length.
 */
function eightTracks(poly: Polygon, radii: readonly number[], area: Area, road: Road, eights: EightKinds, id: string, name: string): TrackDef[] {
  const n = poly.x.length;
  for (const w of waists(poly, radii, road).slice(0, 4)) {
    const { i, j } = w;
    const u = DIR[poly.dir[i] as number] as { x: number; y: number };
    const nx = -u.y;
    const ny = u.x;
    const ax = poly.x[i] as number;
    const ay = poly.y[i] as number;
    const along = (k: number) => ((poly.x[k] as number) - ax) * u.x + ((poly.y[k] as number) - ay) * u.y;
    const rb = Math.max(road.rMin, 30 * road.scale);
    for (const deg of BENDS) {
      const t = TURNS[deg] as { cos: number; sin: number };
      const diagonal = (w.height - 2 * rb * (1 - t.cos)) / t.sin;
      const crossSin = 2 * t.sin * t.cos;
      if (diagonal < (2 * road.width) / crossSin + 10 * road.scale) continue;
      if (diagonal * t.cos < road.clear) continue;
      const c = rb * t.sin + (diagonal * t.cos) / 2;
      const reach = road.width / crossSin / 2 + 4 * road.scale;
      const mid = (w.lo + w.hi) / 2;
      // Places for the X from the middle outwards; a few full checks for each bend.
      let tries = 0;
      for (let step = 0; step <= (w.hi - w.lo) / 2 && tries < 6; step += 2) {
        for (const xi of step === 0 ? [mid] : [mid - step, mid + step]) {
          if (xi - c < w.lo - 1e-9 || xi + c > w.hi + 1e-9) continue;
          const mx = ax + u.x * xi + (nx * w.height) / 2;
          const my = ay + u.y * xi + (ny * w.height) / 2;
          // The X on one screen.
          const onOne = area.screens.some((s) =>
            [-1, 1].every((p) =>
              [-1, 1].every((q) => {
                const x = mx + p * reach * u.x + q * reach * nx;
                const y = my + p * reach * u.y + q * reach * ny;
                return x > s.x + 1 && x < s.x + s.w - 1 && y > s.y + 1 && y < s.y + s.h - 1;
              }),
            ),
          );
          if (!onOne) continue;
          tries++;
          const pieces: Piece[] = [];
          pieces.push(line(xi - c - (radii[i] as number)));
          pieces.push(curve(rb, deg, 1, 1), { ...line(diagonal), x: 2 }, curve(rb, deg, -1, 1));
          pieces.push(line(along(j) - (radii[j] as number) - (xi + c)));
          // The loop from edge i to edge j, backwards.
          for (let k = j; k > i; k--) {
            pieces.push(curve(radii[k] as number, 90, -turnAt(poly, k)));
            if (k - 1 > i) pieces.push(line(edgeStraight(poly, radii, k - 1)));
          }
          pieces.push(line((poly.len[i] as number) - (radii[(i + 1) % n] as number) - (xi + c)));
          pieces.push(curve(rb, deg, -1, 1), { ...line(diagonal), x: 2 }, curve(rb, deg, 1, 1));
          pieces.push(line(xi - c - (along((j + 1) % n) + (radii[(j + 1) % n] as number))));
          // The rest of the loop, forwards.
          for (let q = 1; q <= n - (j - i); q++) {
            const k = (j + q) % n;
            pieces.push(curve(radii[k] as number, 90, turnAt(poly, k)));
            if (k !== i) pieces.push(line(edgeStraight(poly, radii, k)));
          }
          if (pieces.some((p) => p.length < -1e-9)) continue;
          const clean = pieces.filter((p) => p.length > 1e-9);
          const start: Pose = { x: ax + u.x * (radii[i] as number), y: ay + u.y * (radii[i] as number), hx: u.x, hy: u.y };
          const run = trace(clean, start);
          if (Math.abs(run.end.x - start.x) > 1e-6 || Math.abs(run.end.y - start.y) > 1e-6) continue;
          const rho = road.clear / t.cos + 2;
          if (!roadFits(run.samples, run.total, clean, area, road, { x: mx, y: my, rho })) continue;
          const done = eightFrom(clean, run.starts, area, road, eights, id, name);
          if (done.length > 0) return done;
        }
      }
    }
  }
  return [];
}

/** Tracks of a figure eight: the start on a straight along an axis, the crossing (and the bridge) on the two diagonals. */
function eightFrom(pieces: readonly Piece[], starts: readonly Pose[], area: Area, road: Road, eights: EightKinds, id: string, name: string): TrackDef[] {
  const place = startPlaces(pieces, starts, area, road)[0];
  if (!place) return [];
  const from = fromPlace(pieces, place.piece, place.at);
  const diagonals = from.map((p, k) => (p.x === 2 ? k : -1)).filter((k) => k >= 0);
  if (diagonals.length !== 2) return [];
  const [a, b] = diagonals as [number, number];
  const pose = starts[place.piece] as Pose;
  const origin = { x: pose.x + pose.hx * place.at, y: pose.y + pose.hy * place.at, heading: heading(pose) };
  // Directions of the two diagonals, from the trace of the pieces from the start.
  const run = trace(from, { x: origin.x, y: origin.y, hx: pose.hx, hy: pose.hy });
  const da = run.starts[a] as Pose;
  const db = run.starts[b] as Pose;
  const cos = da.hx * db.hx + da.hy * db.hy;
  const sin = da.hx * db.hy - da.hy * db.hx;
  const segments = from.map(toSegment);
  const out: TrackDef[] = [];
  for (const bridge of [false, true]) {
    if (bridge ? !eights.bridge : !eights.cross) continue;
    const track: TrackDef = {
      id: `${id}-${bridge ? 'bridge' : 'cross'}`,
      name,
      width: road.width,
      segments,
      crossing: { a, b, cos, sin, bridge },
      origin,
    };
    out.push(road.scale === 1 ? track : { ...track, scale: road.scale });
  }
  return out;
}

// ------------------------------------------------------------------- tracks

/** Random numbers from a seed (mulberry32): the same layout gives the same tracks. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A loop that fits, with what is needed to make a figure eight from it. */
interface Found {
  track: TrackDef;
  length: number;
  poly: Polygon;
  radii: number[];
  area: Area;
  road: Road;
}

function lengthOf(track: TrackDef): number {
  let sum = 0;
  for (const s of track.segments) sum += s.length;
  return sum;
}

/** Loops for one zoom step, or the problem when the zoom step cannot have one. */
function tracksAt(tiles: readonly TileRect[], road: Road, seed: number, name: string): Found[] | LoopProblem {
  const area = areaFor(tiles, road);
  if ('kind' in area) return area;
  const lines = candidateLines(area, road);
  const rand = random(seed);
  const shapes = new Set<string>();
  const out: Found[] = [];
  const tag = `loop-${tiles.length}-s${Math.round(road.scale * 100)}`;
  for (let restart = 0; restart < RESTARTS; restart++) {
    // A third of the searches takes the edges of the boxes first (simpler shapes), the others mix all lines.
    const jitter = restart % 3 === 0 ? 0.4 : 1.6;
    const xs = pickLines(lines.xs, lines.xNeeds, road.pitch, jitter, rand);
    const ys = pickLines(lines.ys, lines.yNeeds, road.pitch, jitter, rand);
    if (xs.length < 2 || ys.length < 2) continue;
    const search = new Search(xs, ys, area, road);
    const cells = search.cols * search.rows;
    const weights: Weights = {
      corner: ([0.1, 0.25, 0.5][restart % 3] as number) * road.pitch,
      heat: road.pitch,
      iterations: Math.min(4000, 300 + 50 * cells),
    };
    for (const cells of search.run(weights, rand)) {
      const poly = search.polygon(cells);
      if (!poly) continue;
      const key = poly.x.map((x, k) => `${Math.round(x)},${Math.round(poly.y[k] as number)}`).join(' ');
      if (shapes.has(key)) continue;
      shapes.add(key);
      const id = `${tag}-${(hash(key) % 100000).toString(36)}`;
      for (const radii of [cornerRadii(poly, area, road), poly.x.map(() => road.rMin)]) {
        const { pieces, start } = loopPieces(poly, radii);
        if (pieces.some((p) => p.length < -1e-9)) continue;
        const clean = pieces.filter((p) => p.length > 1e-9);
        const run = trace(clean, start);
        if (!roadFits(run.samples, run.total, clean, area, road)) continue;
        const track = loopTrack(clean, run.starts, area, road, id, name);
        if (!track) continue;
        out.push({ track, length: lengthOf(track), poly, radii, area, road });
        break;
      }
    }
  }
  return out;
}

/**
 * Value of a track for the order of the list: long, but a smaller track must be
 * much longer (it has more room for curves) to come before a larger one.
 */
function value(track: TrackDef): number {
  const zoom = trackScale(track);
  return lengthOf(track) * zoom * zoom;
}

/**
 * Tracks for any layout of the devices (see the top of this file). They come
 * from the largest zoom step that fits and EXTRA_SCALES smaller ones. Order:
 * a figure eight first (with a crossing, then with a bridge, when they are
 * switched on), then the loops, the most valuable first (long, large zoom).
 */
export function loopTracks(tiles: readonly TileRect[], laneCount: number, eights: EightKinds = NO_EIGHTS, name = 'Freie Anordnung'): TrackDef[] {
  if (tiles.length === 0) return [];
  const layout = `${laneCount}|${tiles.map((t) => [t.x, t.y, t.w, t.h, t.frameX ?? 0, t.frameY ?? 0].map((v) => v.toFixed(2)).join(',')).join(';')}`;
  const key = `${layout}|${eights.cross ? 1 : 0}${eights.bridge ? 1 : 0}|${name}`;
  const known = cache.get(key);
  if (known) return [...known];
  const tracks = searchTracks(tiles, laneCount, eights, name, hash(layout));
  cache.set(key, tracks);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
  return [...tracks];
}

/**
 * Last results of loopTracks. The lobby asks again after each change, often
 * for the same layout, and one search takes up to a few hundred ms.
 */
const cache = new Map<string, TrackDef[]>();
const CACHE_SIZE = 24;

function searchTracks(tiles: readonly TileRect[], laneCount: number, eights: EightKinds, name: string, seed: number): TrackDef[] {
  const found: Found[] = [];
  let first = -1;
  for (let s = 0; s < TRACK_SCALES.length; s++) {
    if (first >= 0 && s > first + EXTRA_SCALES) break;
    const at = tracksAt(tiles, roadFor(laneCount, TRACK_SCALES[s] as number), seed + s, name);
    if ('kind' in at) continue;
    if (at.length > 0 && first < 0) first = s;
    found.push(...at);
  }
  // Nearly the same shape: the same turns and nearly the same length.
  const seen = new Set<string>();
  const loops = found
    .sort((a, b) => value(b.track) - value(a.track))
    .filter((f) => {
      const turns = f.track.segments.map((s) => (s.curvature > 0 ? 'L' : s.curvature < 0 ? 'R' : '')).join('');
      const key = `${turns}-${Math.round(f.length / 30)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  // One figure eight from the most valuable loops that have a waist.
  let eightList: TrackDef[] = [];
  if (eights.cross || eights.bridge) {
    for (const f of loops.slice(0, 6)) {
      eightList = eightTracks(f.poly, f.radii, f.area, f.road, eights, f.track.id, name);
      if (eightList.length > 0) break;
    }
  }
  return [...eightList, ...loops.map((f) => f.track)].slice(0, MAX_LOOP_TRACKS);
}

/**
 * Why no loop fits on this layout at the smallest zoom step, for the lobby.
 * null when the reason is not known.
 */
export function loopTrackProblem(tiles: readonly TileRect[], laneCount: number): LoopProblem | null {
  const area = areaFor(tiles, roadFor(laneCount, TRACK_SCALES[TRACK_SCALES.length - 1] as number));
  return 'kind' in area ? area : null;
}
