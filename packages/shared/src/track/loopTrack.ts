import { type Box, type TileRect } from '../layout/layout.ts';
import { areaFor, covered, inArea, roadFor, TOLERANCE_MM, TRACK_SCALES, type Area, type LoopProblem, type Road } from './area.ts';
import { curve, eightFrom, hash, layoutSeed, lengthOf, line, loopTrack, random, roadFits, trace, TURNS, type Corners, type Piece, type Pose } from './course.ts';
import { NO_EIGHTS, type EightKinds } from './lineTrack.ts';
import { trackScale, type TrackDef } from './track.ts';

export { roadFor, TRACK_SCALES, type LoopProblem, type Road } from './area.ts';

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

/** Largest number of tracks for one layout. */
export const MAX_LOOP_TRACKS = 12;

/** Searches with other grid lines for each zoom step. */
const RESTARTS = 20;

/** Zoom steps after the first one that fits: smaller tracks give other shapes. */
const EXTRA_SCALES = 3;

/** Loops that are enough to choose from: then no smaller zoom step is needed. */
const ENOUGH = 40;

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

function candidateLines(area: Area, road: Road, both: boolean): { xs: Line[]; ys: Line[]; xNeeds: Need[]; yNeeds: Need[] } {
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
  // On two devices together there is room for lines that each of them alone is too narrow for.
  for (const { a, b, box, acrossX } of area.bridges) {
    const p = area.bands[a] as Box;
    const q = area.bands[b] as Box;
    if (acrossX) {
      addLines(ys, box.minY, box.maxY, road, 3.4);
      yNeeds.push(need(box.minY, box.maxY));
      if (both) addLines(xs, Math.min(p.minX, q.minX), Math.max(p.maxX, q.maxX), road, 2);
    } else {
      addLines(xs, box.minX, box.maxX, road, 3.4);
      xNeeds.push(need(box.minX, box.maxX));
      if (both) addLines(ys, Math.min(p.minY, q.minY), Math.max(p.maxY, q.maxY), road, 2);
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
  run(w: Weights, rand: () => number, full: boolean): Uint8Array[] {
    const { cols, rows } = this;
    if (cols < 1 || rows < 1) return [];
    // From one cell, or from all cells: devices as a ring have a hole that a small area cannot grow over.
    this.cells.fill(full ? 1 : 0);
    this.cells[Math.floor(rand() * cols) * rows + Math.floor(rand() * rows)] = 1;
    this.size = full ? cols * rows : 1;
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

// ------------------------------------------------------------------- tracks

/** A loop that fits, with what is needed to make a figure eight from it. */
interface Found {
  track: TrackDef;
  length: number;
  poly: Polygon;
  radii: number[];
  area: Area;
  road: Road;
}

/** Loops for one zoom step, or the problem when the zoom step cannot have one. */
function tracksAt(tiles: readonly TileRect[], road: Road, seed: number, name: string): Found[] | LoopProblem {
  const area = areaFor(tiles, road);
  if ('kind' in area) return area;
  const single = candidateLines(area, road, false);
  const double = candidateLines(area, road, true);
  const rand = random(seed);
  const shapes = new Set<string>();
  const out: Found[] = [];
  const tag = `loop-${tiles.length}-s${Math.round(road.scale * 100)}`;
  for (let restart = 0; restart < RESTARTS; restart++) {
    // A third of the searches takes the edges of the boxes first (simpler shapes), the others mix all lines.
    const jitter = restart % 3 === 0 ? 0.4 : 1.6;
    const lines = restart % 2 === 0 ? single : double;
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
    for (const cells of search.run(weights, rand, restart % 4 === 3)) {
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
  return loopSearch(tiles, laneCount, eights, name).tracks.slice(0, MAX_LOOP_TRACKS);
}

/** Loops of a layout: the tracks, and the corners of all loops at all zoom steps (the start of the free circuits). */
export interface LoopSearch {
  tracks: TrackDef[];
  corners: Corners[];
}

/** All loops of the search, in the order of loopTracks. */
export function loopSearch(tiles: readonly TileRect[], laneCount: number, eights: EightKinds, name: string): LoopSearch {
  if (tiles.length === 0) return { tracks: [], corners: [] };
  const seed = layoutSeed(tiles, laneCount);
  const found: Found[] = [];
  let first = -1;
  for (let s = 0; s < TRACK_SCALES.length; s++) {
    if (first >= 0 && (s > first + EXTRA_SCALES || found.length >= ENOUGH)) break;
    const at = tracksAt(tiles, roadFor(laneCount, TRACK_SCALES[s] as number), seed + s, name);
    if ('kind' in at) continue;
    if (at.length > 0 && first < 0) first = s;
    found.push(...at);
  }
  // Nearly the same track: the same turns and nearly the same length.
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
  return { tracks: [...eightList, ...loops.map((f) => f.track)], corners: found.map((f) => f.poly) };
}

/**
 * Why no loop fits on this layout at the smallest zoom step, for the lobby.
 * null when the reason is not known.
 */
export function loopTrackProblem(tiles: readonly TileRect[], laneCount: number): LoopProblem | null {
  const area = areaFor(tiles, roadFor(laneCount, TRACK_SCALES[TRACK_SCALES.length - 1] as number));
  return 'kind' in area ? area : null;
}