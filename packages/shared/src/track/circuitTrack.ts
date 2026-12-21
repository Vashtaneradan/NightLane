import type { Box, TileRect } from '../layout/layout.ts';
import { areaFor, roadFor, TRACK_SCALES, type Area, type Road } from './area.ts';
import { angleOf, bend, eightFrom, layoutSeed, line, loopTrack, random, roadFits, trace, type Corners, type Piece, type Pose } from './course.ts';
import type { EightKinds } from './lineTrack.ts';
import { treeOutline } from './outline.ts';
import type { TrackDef } from './track.ts';
import { shapeDistance, shapeOf } from './variety.ts';

/**
 * Free circuits (KONZEPT.md, section 7.7): tracks with straights in any
 * direction and curves of any angle. The loops of loopTrack.ts have only right
 * angles and need one U-turn between two grid lines. On a narrow layout, for
 * example four phones as a square, almost only ovals are left. A free circuit
 * can bend a little, so it has room for dents, chicanes, diagonals and figure
 * eights at a larger zoom.
 *
 * Each circuit starts from the corners of a loop, from a box around all
 * devices, or from a tree of devices (outline.ts). A figure eight starts from
 * a loop where two edges change partners, so that they cross. Then the corners
 * move at random (threshold accepting). The value is a long road with many
 * curves. The road rules cost more and more during the search: road outside
 * the area, two parts of the road too near each other, curves without room,
 * and devices without road.
 *
 * All lanes of a circuit have the same length:
 * - A loop has two straights in exactly opposite directions with half a turn
 *   between them. They get the two lane crossings.
 * - A figure eight has a total turn of 0.
 *
 * Only + - * / and Math.sqrt, and random numbers from a seed: the result is
 * the same on every engine.
 */

/** What a search prefers. Other values give other shapes. */
interface Style {
  eight: boolean;
  /** Largest number of corners. */
  corners: number;
  /** Value of each mm of road, in mm. */
  long: number;
  /** Value of each half turn of all curves together, in U-turns: more means more left and right curves. */
  turn: number;
  /** Cost of each corner, in U-turns. */
  corner: number;
  /** Largest radius of a curve, in mm at zoom 1. */
  radius: number;
  iterations: number;
  /** Size of the first random changes, 1 = as large as a U-turn. Smaller changes keep more of the start. */
  heat: number;
}

/** Two edges with a special role: the lane crossings of a loop, or the X of a figure eight. */
interface Pair {
  a: number;
  b: number;
}

const MAX_CORNERS = 20;
const MAX_SAMPLES = 1000;

/** The rules are kept when their cost is below this, in mm. The full check comes after the search. */
const HARD_OK = 0.5;

/**
 * Distance between two points along the road, in parts of the smallest
 * distance of two roads. A search starts with few points (COARSE_STEP), which
 * is much faster, and uses all points (STEP) from FINE_FROM of its changes on.
 */
const STEP = 0.33;
const COARSE_STEP = 0.6;
const FINE_FROM = 0.6;

/** Cost of a straight that is nearly along an axis, in U-turns. */
const SQUARE = 0.12;

/** Cost of each mm of hidden road, in mm: the road crosses an edge straight and does not run along it. */
const HIDDEN = 1.8;

/** Smallest sin of the angle of an X: about 57°. */
const MIN_CROSS_SIN = 0.84;

// ------------------------------------------------------------------- map

/** Cell of the map, in mm. */
const CELL_MM = 2;

/** Edge of the map around the area, in mm. */
const MAP_PAD_MM = 24;

/** Distance to the area for a point outside the map, in mm. */
const FAR_MM = 60;

/** Map of the area: how far a point is outside, how much of the road is hidden in a gap, and the device under it. */
class AreaMap {
  private readonly minX: number;
  private readonly minY: number;
  private readonly cols: number;
  private readonly rows: number;
  /** Distance to the area in mm, 0 inside. */
  private readonly outside: Float32Array;
  /** 1 when all four grid points around the cell are inside the area. */
  private readonly inside: Uint8Array;
  /** Part of the road that a gap between two screens hides, 0 to 1. */
  readonly hidden: Float32Array;
  /** Device under the cell, or −1. */
  readonly device: Int8Array;
  /** Points and pairs of points that the searches on this map looked at. */
  work = 0;

  constructor(
    readonly area: Area,
    readonly road: Road,
  ) {
    const box: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const b of area.boxes) {
      box.minX = Math.min(box.minX, b.minX);
      box.minY = Math.min(box.minY, b.minY);
      box.maxX = Math.max(box.maxX, b.maxX);
      box.maxY = Math.max(box.maxY, b.maxY);
    }
    this.minX = box.minX - MAP_PAD_MM;
    this.minY = box.minY - MAP_PAD_MM;
    this.cols = Math.ceil((box.maxX - box.minX + 2 * MAP_PAD_MM) / CELL_MM) + 1;
    this.rows = Math.ceil((box.maxY - box.minY + 2 * MAP_PAD_MM) / CELL_MM) + 1;
    const size = this.cols * this.rows;
    this.outside = new Float32Array(size);
    this.inside = new Uint8Array(size);
    this.hidden = new Float32Array(size);
    this.device = new Int8Array(size).fill(-1);
    const half = road.width / 2;
    for (let i = 0; i < this.cols; i++) {
      const x = this.minX + i * CELL_MM;
      for (let j = 0; j < this.rows; j++) {
        const y = this.minY + j * CELL_MM;
        const k = i * this.rows + j;
        this.outside[k] = distanceTo(area.boxes, x, y);
        // The cell belongs to its middle.
        const mx = x + CELL_MM / 2;
        const my = y + CELL_MM / 2;
        let inner = 0;
        area.screens.forEach((t, d) => {
          const m = Math.min(mx - t.x, t.x + t.w - mx, my - t.y, t.y + t.h - my);
          if (m > inner) {
            inner = m;
            this.device[k] = d;
          }
        });
        this.hidden[k] = inner >= half ? 0 : 1 - inner / half;
      }
    }
    for (let i = 0; i + 1 < this.cols; i++) {
      for (let j = 0; j + 1 < this.rows; j++) {
        const k = i * this.rows + j;
        const q = k + this.rows;
        const sum = (this.outside[k] as number) + (this.outside[k + 1] as number) + (this.outside[q] as number) + (this.outside[q + 1] as number);
        this.inside[k] = sum === 0 ? 1 : 0;
      }
    }
  }

  /** Cell of a point, −1 outside the map. */
  cell(x: number, y: number): number {
    const u = (x - this.minX) / CELL_MM;
    const v = (y - this.minY) / CELL_MM;
    return u >= 0 && v >= 0 && u < this.cols - 1 && v < this.rows - 1 ? Math.floor(u) * this.rows + Math.floor(v) : -1;
  }

  /** Distance of a point in cell k to the area in mm, 0 inside. */
  distance(k: number, x: number, y: number): number {
    if (k < 0) return FAR_MM;
    if (this.inside[k] === 1) return 0;
    const i = Math.floor(k / this.rows);
    const fu = (x - this.minX) / CELL_MM - i;
    const fv = (y - this.minY) / CELL_MM - (k - i * this.rows);
    const { outside } = this;
    const q = k + this.rows;
    const low = (outside[k] as number) * (1 - fv) + (outside[k + 1] as number) * fv;
    const high = (outside[q] as number) * (1 - fv) + (outside[q + 1] as number) * fv;
    return low * (1 - fu) + high * fu;
  }
}

/** Distance from a point to the nearest box, 0 inside. */
function distanceTo(boxes: readonly Box[], x: number, y: number): number {
  let best = Infinity;
  for (const b of boxes) {
    const dx = x < b.minX ? b.minX - x : x > b.maxX ? x - b.maxX : 0;
    const dy = y < b.minY ? b.minY - y : y > b.maxY ? y - b.maxY : 0;
    const d = dx * dx + dy * dy;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

// ------------------------------------------------------------------- search

/** A copy of the corners and the pair. */
class Snapshot {
  private n = 0;
  private a = 0;
  private b = 0;
  private readonly x = new Float64Array(MAX_CORNERS);
  private readonly y = new Float64Array(MAX_CORNERS);

  take(n: number, x: Float64Array, y: Float64Array, pair: Pair): void {
    this.n = n;
    for (let k = 0; k < n; k++) {
      this.x[k] = x[k] as number;
      this.y[k] = y[k] as number;
    }
    this.a = pair.a;
    this.b = pair.b;
  }

  give(x: Float64Array, y: Float64Array, pair: Pair): number {
    for (let k = 0; k < this.n; k++) {
      x[k] = this.x[k] as number;
      y[k] = this.y[k] as number;
    }
    pair.a = this.a;
    pair.b = this.b;
    return this.n;
  }
}

/** The crossing point of a figure eight and the straight road from it to each side. */
interface Cross {
  x: number;
  y: number;
  sin: number;
  reach: number;
}

/** One search: the corners of a circuit, its value, and the random changes. */
class Circuit {
  private n: number;
  private readonly x = new Float64Array(MAX_CORNERS);
  private readonly y = new Float64Array(MAX_CORNERS);
  private readonly pair: Pair;
  /** Edge after each corner: direction and length. */
  private readonly ux = new Float64Array(MAX_CORNERS);
  private readonly uy = new Float64Array(MAX_CORNERS);
  private readonly len = new Float64Array(MAX_CORNERS);
  /** Curve at each corner: +1 left or −1 right, tan of half the turn, radius. */
  private readonly side = new Float64Array(MAX_CORNERS);
  private readonly tan = new Float64Array(MAX_CORNERS);
  private readonly rad = new Float64Array(MAX_CORNERS);
  /** Points along the road: place, distance from the start, and edge (−1 in a curve). */
  private readonly sx = new Float64Array(MAX_SAMPLES);
  private readonly sy = new Float64Array(MAX_SAMPLES);
  private readonly ss = new Float64Array(MAX_SAMPLES);
  private readonly se = new Int16Array(MAX_SAMPLES);
  private readonly visits: Float64Array;
  private cross: Cross | null = null;
  /** Distance between two points along the road, in parts of road.clear. */
  private step = STEP;
  /** Result of the last call of score: value of the road, and cost of the rules that it breaks. */
  private value = 0;
  private hard = 0;
  /** Points on hidden road, each with its hidden part (areaCost). */
  private hidden = 0;

  constructor(
    corners: Corners,
    pair: Pair,
    private readonly map: AreaMap,
    private readonly style: Style,
  ) {
    this.n = corners.x.length;
    this.x.set(corners.x);
    this.y.set(corners.y);
    this.pair = { ...pair };
    this.visits = new Float64Array(map.area.screens.length);
  }

  /**
   * Turn edge b of a loop around its middle into exactly the opposite
   * direction of edge a, so that there is half a turn between the two lane
   * crossings.
   */
  private align(): void {
    if (this.style.eight) return;
    const { n, x, y } = this;
    const { a, b } = this.pair;
    const a1 = a + 1 === n ? 0 : a + 1;
    const b1 = b + 1 === n ? 0 : b + 1;
    const dx = (x[a1] as number) - (x[a] as number);
    const dy = (y[a1] as number) - (y[a] as number);
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1e-6) return;
    const ex = (x[b1] as number) - (x[b] as number);
    const ey = (y[b1] as number) - (y[b] as number);
    const half = Math.sqrt(ex * ex + ey * ey) / 2 / d;
    const mx = ((x[b] as number) + (x[b1] as number)) / 2;
    const my = ((y[b] as number) + (y[b1] as number)) / 2;
    x[b] = mx + dx * half;
    y[b] = my + dy * half;
    x[b1] = mx - dx * half;
    y[b1] = my - dy * half;
  }

  /** Edges and curves of the corners. Returns the cost of curves without room. */
  private shape(): number {
    const { n, x, y, ux, uy, len, side, tan, rad } = this;
    const { road } = this.map;
    let cost = 0;
    for (let k = 0; k < n; k++) {
      const q = k + 1 === n ? 0 : k + 1;
      const dx = (x[q] as number) - (x[k] as number);
      const dy = (y[q] as number) - (y[k] as number);
      const l = Math.sqrt(dx * dx + dy * dy) + 1e-9;
      ux[k] = dx / l;
      uy[k] = dy / l;
      len[k] = l;
    }
    for (let k = 0; k < n; k++) {
      const p = k === 0 ? n - 1 : k - 1;
      const c = (ux[p] as number) * (ux[k] as number) + (uy[p] as number) * (uy[k] as number);
      const s = (ux[p] as number) * (uy[k] as number) - (uy[p] as number) * (ux[k] as number);
      side[k] = s < 0 ? -1 : 1;
      // One corner turns by about 125° at most. More needs two corners.
      if (c < -0.57) cost += (-0.57 - c) * 12 * road.pitch;
      tan[k] = (s < 0 ? -s : s) / Math.max(0.12, 1 + c);
      rad[k] = Infinity;
    }
    for (let k = 0; k < n; k++) {
      const q = k + 1 === n ? 0 : k + 1;
      const need = (tan[k] as number) + (tan[q] as number);
      const fits = (len[k] as number) / Math.max(need, 1e-6);
      if (fits < road.rMin) cost += 3 * (need * road.rMin - (len[k] as number));
      if (fits < (rad[k] as number)) rad[k] = fits;
      if (fits < (rad[q] as number)) rad[q] = fits;
    }
    const most = Math.max(road.rMin, this.style.radius * road.scale);
    for (let k = 0; k < n; k++) rad[k] = Math.max(road.rMin, Math.min(most, 0.9 * (rad[k] as number)));
    return cost;
  }

  /** Straight part of edge k, between its two curves. */
  private straight(k: number): number {
    const q = k + 1 === this.n ? 0 : k + 1;
    return (this.len[k] as number) - (this.rad[k] as number) * (this.tan[k] as number) - (this.rad[q] as number) * (this.tan[q] as number);
  }

  /**
   * Value and rules of the corners (value, hard). Returns value − weight · hard,
   * or −Infinity as soon as it is certain that the result is below `floor`.
   */
  private score(weight: number, floor: number): number {
    const { n, ux, uy, len, tan, rad, style } = this;
    const { road } = this.map;
    let hard = this.shape();
    hard += style.eight ? this.crossCost() : this.swapCost();
    let total = 0;
    let bonus = 0;
    for (let k = 0; k < n; k++) {
      const t = tan[k] as number;
      const r = rad[k] as number;
      // Turn of the curve: 2 · arctan(t), near enough for the score.
      const turn = (2 * t) / (1 + 0.28 * t * Math.min(t, 1.8));
      total += (len[k] as number) + r * (turn - 2 * t);
      bonus += (style.turn * turn) / Math.PI - style.corner * Math.min(1, 4 * t);
      // A straight that is nearly along an axis looks wrong: exactly along it, or clearly not.
      const off = Math.min(Math.abs(ux[k] as number), Math.abs(uy[k] as number));
      if (off < 0.26) bonus -= SQUARE * Math.min(1, off / 0.1, (0.26 - off) / 0.08);
    }
    const most = style.long * total + road.pitch * bonus;
    if (most - weight * hard < floor) return -Infinity;

    const count = this.sample();
    this.map.work += 5 * count;
    const each = total / Math.max(1, count);
    hard += this.areaCost(count, each);
    const value = most - HIDDEN * this.hidden * each;
    if (value - weight * hard < floor) return -Infinity;

    hard += this.clearCost(count, total);
    this.value = value;
    this.hard = hard;
    return value - weight * hard;
  }

  /** Points along the road. Returns their number. */
  private sample(): number {
    const { n, x, y, ux, uy, len, tan, rad, sx, sy, ss, se } = this;
    const step = this.step * this.map.road.clear;
    let count = 0;
    let s = 0;
    for (let k = 0; k < n; k++) {
      const q = k + 1 === n ? 0 : k + 1;
      const from = (rad[k] as number) * (tan[k] as number);
      const t = tan[q] as number;
      const r = rad[q] as number;
      const straight = (len[k] as number) - from - r * t;
      if (straight > 0) {
        const m = Math.ceil(straight / step);
        for (let i = 0; i < m && count < MAX_SAMPLES; i++) {
          const at = (straight * i) / m;
          sx[count] = (x[k] as number) + (ux[k] as number) * (from + at);
          sy[count] = (y[k] as number) + (uy[k] as number) * (from + at);
          ss[count] = s + at;
          se[count++] = k;
        }
        s += straight;
      }
      // The curve as a rational Bézier curve: its points are exactly on the arc.
      const arc = (2 * r * t) / (1 + 0.28 * t * Math.min(t, 1.8));
      const cx = x[q] as number;
      const cy = y[q] as number;
      const x1 = cx - (ux[k] as number) * r * t;
      const y1 = cy - (uy[k] as number) * r * t;
      const x2 = cx + (ux[q] as number) * r * t;
      const y2 = cy + (uy[q] as number) * r * t;
      const w = 1 / Math.sqrt(1 + t * t);
      const m = Math.max(1, Math.ceil(arc / step));
      for (let i = 0; i < m && count < MAX_SAMPLES; i++) {
        const f = i / m;
        const wa = (1 - f) * (1 - f);
        const wb = 2 * f * (1 - f) * w;
        const wc = f * f;
        const sum = wa + wb + wc;
        sx[count] = (wa * x1 + wb * cx + wc * x2) / sum;
        sy[count] = (wa * y1 + wb * cy + wc * y2) / sum;
        ss[count] = s + arc * f;
        se[count++] = -1;
      }
      s += arc;
    }
    return count;
  }

  /** Road outside the area, and devices without enough road. Also counts the hidden road (hidden). */
  private areaCost(count: number, each: number): number {
    const { sx, sy, map, visits } = this;
    visits.fill(0);
    let outside = 0;
    let hidden = 0;
    for (let i = 0; i < count; i++) {
      const px = sx[i] as number;
      const py = sy[i] as number;
      const k = map.cell(px, py);
      const far = map.distance(k, px, py);
      if (far > 0.2) outside += far;
      if (k < 0) continue;
      hidden += map.hidden[k] as number;
      const d = map.device[k] as number;
      if (d >= 0) visits[d] = (visits[d] as number) + each;
    }
    this.hidden = hidden;
    let cost = outside * each;
    for (let d = 0; d < visits.length; d++) cost += 6 * Math.max(0, 1.3 * map.road.visit - (visits[d] as number));
    return cost;
  }

  /** Two parts of the road that are too near each other. The X of a figure eight is allowed. */
  private clearCost(count: number, total: number): number {
    const { sx, sy, ss, se, cross } = this;
    const { road } = this.map;
    const { a, b } = this.pair;
    const step = this.step * road.clear;
    const clear = road.clear + 0.3;
    const near = 1.7 * clear;
    const skip = Math.max(1, Math.floor(near / step));
    const rho = crossRadius(road) + 0.05 * road.clear;
    let tight = 0;
    let pairs = 0;
    // Every second point against all later points: near enough for the search.
    for (let i = 0; i < count; i += 2) {
      const px = sx[i] as number;
      const py = sy[i] as number;
      const ps = ss[i] as number;
      const inX = cross !== null && (se[i] === a || se[i] === b) && (px - cross.x) * (px - cross.x) + (py - cross.y) * (py - cross.y) < rho * rho;
      let j = i + skip;
      while (j < count) {
        pairs++;
        const ds = (ss[j] as number) - ps;
        if (total - ds < near) break;
        const dx = (sx[j] as number) - px;
        const dy = (sy[j] as number) - py;
        const d2 = dx * dx + dy * dy;
        if (d2 >= clear * clear) {
          // A step is at most `step` long, so the next points cannot be too near yet.
          j += d2 > 2.8 * clear * clear ? Math.max(1, Math.floor((Math.sqrt(d2) - clear) / step)) : 1;
          continue;
        }
        if (ds >= near && !(inX && (se[j] === a || se[j] === b))) tight += clear - Math.sqrt(d2);
        j++;
      }
    }
    this.map.work += pairs;
    return 2 * tight * step;
  }

  /** The two straights of a loop need room for the lane crossings. */
  private swapCost(): number {
    const need = this.map.road.zone + 10;
    return 4 * (Math.max(0, need - this.straight(this.pair.a)) + Math.max(0, need - this.straight(this.pair.b)));
  }

  /** The X of a figure eight: a wide angle, on one screen, and straight road around it. */
  private crossCost(): number {
    const { x, y, ux, uy, rad, tan } = this;
    const { road } = this.map;
    const { a, b } = this.pair;
    const ax = ux[a] as number;
    const ay = uy[a] as number;
    const bx = ux[b] as number;
    const by = uy[b] as number;
    const det = ax * by - ay * bx;
    const sin = Math.abs(det);
    this.cross = null;
    if (sin < 0.3) return 40 * road.pitch;
    let cost = sin < MIN_CROSS_SIN + 0.02 ? (MIN_CROSS_SIN + 0.02 - sin) * 8 * road.pitch : 0;
    const dx = (x[b] as number) - (x[a] as number);
    const dy = (y[b] as number) - (y[a] as number);
    const ta = (dx * by - dy * bx) / det;
    const tb = (dx * ay - dy * ax) / det;
    const cx = (x[a] as number) + ax * ta;
    const cy = (y[a] as number) + ay * ta;
    // The common part of both roads and the ramps of a bridge.
    const reach = road.width / 2 / sin + 6 * road.scale;
    this.cross = { x: cx, y: cy, sin, reach };
    const fromA = ta - (rad[a] as number) * (tan[a] as number);
    const fromB = tb - (rad[b] as number) * (tan[b] as number);
    cost += 4 * (Math.max(0, reach - fromA) + Math.max(0, reach - this.straight(a) + fromA));
    cost += 4 * (Math.max(0, reach - fromB) + Math.max(0, reach - this.straight(b) + fromB));
    return cost + 6 * this.crossOutside(2);
  }

  /** How far the common part of both roads at the X is outside the best screen, in mm. */
  private crossOutside(margin: number): number {
    const c = this.cross;
    if (!c) return FAR_MM;
    const { ux, uy, map } = this;
    const { a, b } = this.pair;
    const hx = ((Math.abs(ux[a] as number) + Math.abs(ux[b] as number)) * map.road.width) / 2 / c.sin + margin;
    const hy = ((Math.abs(uy[a] as number) + Math.abs(uy[b] as number)) * map.road.width) / 2 / c.sin + margin;
    let best = Infinity;
    for (const t of map.area.screens) {
      const out = Math.max(0, t.x - c.x + hx) + Math.max(0, c.x + hx - t.x - t.w) + Math.max(0, t.y - c.y + hy) + Math.max(0, c.y + hy - t.y - t.h);
      if (out < best) best = out;
    }
    return best;
  }

  /** A new corner after corner k. An edge of the pair at k keeps its first part, or its second part with `second`. */
  private insert(k: number, px: number, py: number, second: boolean): void {
    const { x, y, pair } = this;
    for (let q = this.n; q > k + 1; q--) {
      x[q] = x[q - 1] as number;
      y[q] = y[q - 1] as number;
    }
    x[k + 1] = px;
    y[k + 1] = py;
    this.n++;
    if (pair.a > k || (pair.a === k && second)) pair.a++;
    if (pair.b > k || (pair.b === k && second)) pair.b++;
  }

  /** Take corner k away. Returns false when the pair needs both edges at this corner. */
  private remove(k: number): boolean {
    const { x, y, pair, n } = this;
    if (n <= 4) return false;
    const p = k === 0 ? n - 1 : k - 1;
    if ((pair.a === k && pair.b === p) || (pair.b === k && pair.a === p)) return false;
    for (let q = k; q < n - 1; q++) {
      x[q] = x[q + 1] as number;
      y[q] = y[q + 1] as number;
    }
    this.n--;
    // Edge k becomes a part of the edge before it. The edges after corner k move down by one.
    const moved = (e: number): number => {
      const merged = e === k ? p : e;
      return merged > k || (k === 0 && merged === p) ? merged - 1 : merged;
    };
    pair.a = moved(pair.a);
    pair.b = moved(pair.b);
    return true;
  }

  /** One random change of the corners. Returns false when nothing changed. */
  private change(heat: number, rand: () => number): boolean {
    const { x, y, ux, uy, len, n } = this;
    const { road } = this.map;
    const k = Math.floor(rand() * n);
    const q = k + 1 === n ? 0 : k + 1;
    const kind = rand();
    if ((this.tan[k] as number) > 1.4 && kind < 0.4) {
      // A sharp corner becomes two corners.
      if (n >= MAX_CORNERS) return false;
      const p = k === 0 ? n - 1 : k - 1;
      const h = Math.min(0.4 * (len[p] as number), 0.4 * (len[k] as number), road.pitch);
      const px = x[k] as number;
      const py = y[k] as number;
      x[k] = px - (ux[p] as number) * h;
      y[k] = py - (uy[p] as number) * h;
      this.insert(k, px + (ux[k] as number) * h, py + (uy[k] as number) * h, true);
      return true;
    }
    if (kind < 0.1) {
      // A new corner on an edge.
      if (n >= this.style.corners || (len[k] as number) < 1.6 * road.rMin) return false;
      const f = (0.3 + 0.4 * rand()) * (len[k] as number);
      const off = (2 * rand() - 1) * 0.6 * road.pitch;
      const px = (x[k] as number) + f * (ux[k] as number) - off * (uy[k] as number);
      const py = (y[k] as number) + f * (uy[k] as number) + off * (ux[k] as number);
      this.insert(k, px, py, rand() < 0.5);
      return true;
    }
    if (kind < 0.18) return this.remove(k);
    const size = road.pitch * (0.03 + 0.7 * heat);
    const dx = (2 * rand() - 1) * size;
    const dy = (2 * rand() - 1) * size;
    x[k] = (x[k] as number) + dx;
    y[k] = (y[k] as number) + dy;
    if (kind < 0.48) {
      // The whole edge moves.
      x[q] = (x[q] as number) + dx;
      y[q] = (y[q] as number) + dy;
    }
    return true;
  }

  /**
   * Threshold accepting from the first corners: a change that makes the score
   * worse by less than a random part of the threshold is taken. The threshold
   * falls to 0, and the rules cost more and more. Returns false when no
   * circuit keeps the rules.
   */
  run(rand: () => number): boolean {
    const { x, y, style, pair } = this;
    const { road } = this.map;
    const before = new Snapshot();
    const best = new Snapshot();
    const fine = Math.floor(FINE_FROM * style.iterations);
    this.step = COARSE_STEP;
    this.align();
    this.score(1, -Infinity);
    let value = this.value;
    let hard = this.hard;
    let top = -Infinity;
    for (let it = 0; it < style.iterations; it++) {
      const t = it / style.iterations;
      const heat = style.heat * (1 - t) * (1 - t);
      if (it === fine) {
        // From here on with all points: the score of the corners changes a little.
        this.step = STEP;
        this.score(1, -Infinity);
        value = this.value;
        hard = this.hard;
      }
      const weight = 0.1 + 30 * t * t * t;
      // A search that still breaks the rules by much almost never finds a circuit: stop it early.
      const cold = (1 - t) / 0.8;
      if (cold < 1 && hard > 12 * road.pitch * cold * cold * cold * cold + HARD_OK) return false;
      before.take(this.n, x, y, pair);
      if (!this.change(heat, rand)) continue;
      this.align();
      const floor = value - weight * hard - heat * 0.8 * road.pitch * rand();
      if (this.score(weight, floor) < floor) {
        this.n = before.give(x, y, pair);
        // The next change reads the edges.
        this.shape();
        continue;
      }
      value = this.value;
      hard = this.hard;
      if (hard < HARD_OK && value > top) {
        top = value;
        best.take(this.n, x, y, pair);
      }
    }
    if (top === -Infinity) return false;
    this.n = best.give(x, y, pair);
    this.square();
    return true;
  }

  /** Straights that are nearly along an axis go exactly along it, when the rules allow it. */
  private square(): void {
    const { x, y, ux, uy, pair } = this;
    const before = new Snapshot();
    this.shape();
    for (let k = 0; k < this.n; k++) {
      const upright = Math.abs(ux[k] as number) < Math.abs(uy[k] as number);
      if (Math.min(Math.abs(ux[k] as number), Math.abs(uy[k] as number)) > 0.09) continue;
      before.take(this.n, x, y, pair);
      const q = k + 1 === this.n ? 0 : k + 1;
      const v = upright ? x : y;
      v[k] = v[q] = ((v[k] as number) + (v[q] as number)) / 2;
      this.align();
      if (this.score(1, -Infinity) === -Infinity || this.hard > HARD_OK) this.n = before.give(x, y, pair);
      this.shape();
    }
  }

  /** The circuit as pieces from the straight of edge 0, or null when a straight is too short. */
  pieces(): { pieces: Piece[]; start: Pose; cross?: { x: number; y: number; rho: number } } | null {
    this.shape();
    const { n, x, y, ux, uy, side, rad, tan, style } = this;
    const { road } = this.map;
    const { a, b } = this.pair;
    if (style.eight) {
      this.crossCost();
      if (!this.cross || this.cross.sin < MIN_CROSS_SIN || this.crossOutside(1) > 0) return null;
    }
    const cross = style.eight ? this.cross : null;
    const out: Piece[] = [];
    for (let k = 0; k < n; k++) {
      const q = (k + 1) % n;
      const straight = this.straight(k);
      if (straight < -1e-9) return null;
      if (cross && (k === a || k === b)) {
        // The diagonal of the X: its middle is the crossing point.
        const at = (cross.x - (x[k] as number)) * (ux[k] as number) + (cross.y - (y[k] as number)) * (uy[k] as number) - (rad[k] as number) * (tan[k] as number);
        const half = Math.min(at, straight - at, cross.reach + 8 * road.scale);
        if (half < cross.reach - 1) return null;
        out.push({ ...line(at - half), x: 3 }, { ...line(2 * half), x: 2 }, { ...line(straight - at - half), x: 3 });
      } else {
        out.push(line(straight));
      }
      const cos = (ux[k] as number) * (ux[q] as number) + (uy[k] as number) * (uy[q] as number);
      const sin = Math.abs((ux[k] as number) * (uy[q] as number) - (uy[k] as number) * (ux[q] as number));
      if (sin > 1e-9) out.push(bend(rad[q] as number, cos, sin, side[q] as number));
    }
    const from = (rad[0] as number) * (tan[0] as number);
    const hx = ux[0] as number;
    const hy = uy[0] as number;
    const start: Pose = { x: (x[0] as number) + hx * from, y: (y[0] as number) + hy * from, hx, hy };
    const pieces = out.filter((p) => p.length > 1e-9);
    return cross ? { pieces, start, cross: { x: cross.x, y: cross.y, rho: crossRadius(road) } } : { pieces, start };
  }
}

/** The two roads of an X may be near each other up to this distance from the crossing point, in mm. */
function crossRadius(road: Road): number {
  return 1.25 * road.clear + 2;
}

// ------------------------------------------------------------------- start

/** Turn from edge a to edge b of a loop, in radians. */
function turnBetween(c: Corners, a: number, b: number): number {
  const n = c.x.length;
  let sum = 0;
  for (let k = a + 1; k <= b; k++) {
    const p = (k + n - 1) % n;
    const q = (k + 1) % n;
    const ux = (c.x[k] as number) - (c.x[p] as number);
    const uy = (c.y[k] as number) - (c.y[p] as number);
    const vx = (c.x[q] as number) - (c.x[k] as number);
    const vy = (c.y[q] as number) - (c.y[k] as number);
    const d = Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy)) + 1e-12;
    const s = (ux * vy - uy * vx) / d;
    const turn = angleOf((ux * vx + uy * vy) / d, s < 0 ? -s : s);
    sum += s < 0 ? -turn : turn;
  }
  return sum;
}

/** Edges change partners: edge i goes to the start of edge j, and the part between them runs backwards. The two new edges cross. */
function twisted(c: Corners, i: number, j: number): Corners {
  const turn = (v: readonly number[]): number[] => [...v.slice(0, i + 1), ...v.slice(i + 1, j + 1).reverse(), ...v.slice(j + 1)];
  return { x: turn(c.x), y: turn(c.y) };
}

/**
 * One random circuit from the corners of a loop with right angles (a loop of
 * any zoom). A figure eight gives one track for each kind that is switched on.
 * Empty when the search finds no circuit that fits.
 */
function circuit(seed: Corners, map: AreaMap, style: Style, rand: () => number, eights: EightKinds, id: string, name: string): TrackDef[] {
  const n = seed.x.length;
  if (n < 4 || n >= MAX_CORNERS) return [];
  // Two edges with half a turn between them run in opposite directions.
  const pairs: Pair[] = [];
  for (let a = 0; a < n; a++) {
    for (let b = a + 2; b < n; b++) if (!(a === 0 && b === n - 1) && Math.abs(turnBetween(seed, a, b) - Math.PI) < 0.4) pairs.push({ a, b });
  }
  const pair = pairs[Math.floor(rand() * pairs.length)];
  if (!pair) return [];
  const search = new Circuit(style.eight ? twisted(seed, pair.a, pair.b) : seed, pair, map, style);
  if (!search.run(rand)) return [];
  const made = search.pieces();
  if (!made) return [];
  const { pieces, start, cross } = made;
  const { area, road } = map;
  const run = trace(pieces, start);
  if (Math.abs(run.end.x - start.x) > 1e-6 || Math.abs(run.end.y - start.y) > 1e-6) return [];
  // One turn for a loop, none for a figure eight: only then all lanes have the same length.
  let turn = 0;
  for (const p of pieces) if (p.sign !== 0) turn += (p.sign * p.length) / p.r;
  if (Math.abs(turn - (style.eight ? 0 : 2 * Math.PI)) > 1e-8) return [];
  if (!roadFits(run.samples, run.total, pieces, area, road, cross)) return [];
  if (style.eight) return eightFrom(pieces, run.starts, area, road, eights, id, name);
  const track = loopTrack(pieces, run.starts, area, road, id, name);
  return track ? [track] : [];
}

// ------------------------------------------------------------------- tracks

/** Changes in one search. */
const ITERATIONS = 500;

/**
 * Work for one layout: the number of points and pairs of points that the
 * searches look at. This limits the time (about 300 ms in Node), and unlike a
 * clock it is the same on every engine.
 */
const MAX_WORK = 30e6;

/** Work that each search counts at least, so that searches that stop early also use up the budget. */
const MIN_WORK = 20e3;

/** Work that each kind of search gets before its result decides how often it runs. */
const FIRST_WORK = 0.5e6;

/** Circuits with a new shape that are enough to choose from. */
const ENOUGH = 24;

/** A circuit has a new shape when its distance to all other tracks is at least this (variety.ts). */
const NEW_SHAPE = 0.5;

/** Preferences of the next search, at random. */
function nextStyle(eight: boolean, tree: boolean, rand: () => number): Style {
  const pick = (list: readonly number[]): number => list[Math.floor(rand() * list.length)] as number;
  return {
    eight,
    corners: 8 + Math.floor(8 * rand()),
    long: pick([0.15, 0.3, 0.6]),
    turn: pick(eight ? [0.3, 0.8] : [0.5, 1.5, 2.5]),
    corner: pick([0.05, 0.12, 0.2]),
    radius: pick([34, 45, 60]),
    iterations: ITERATIONS,
    heat: tree ? 0.6 : 1,
  };
}

/** Corners of the box around all devices, half a phone width inside. */
function boxAround(tiles: readonly TileRect[]): Corners {
  const inside = 25;
  const x0 = Math.min(...tiles.map((t) => t.x)) + inside;
  const y0 = Math.min(...tiles.map((t) => t.y)) + inside;
  const x1 = Math.max(...tiles.map((t) => t.x + t.w)) - inside;
  const y1 = Math.max(...tiles.map((t) => t.y + t.h)) - inside;
  return { x: [x0, x1, x1, x0], y: [y0, y0, y1, y1] };
}

/** One kind of search: a zoom step, loop or figure eight, and where it starts. The numbers say how well it works on this layout. */
interface Kind {
  map: AreaMap;
  eight: boolean;
  tree: boolean;
  id: string;
  /** Work so far. */
  spent: number;
  /** Tracks with a new shape so far. */
  fresh: number;
}

/**
 * Free circuits for any layout of the devices. A search starts from the
 * corners of a loop of the same layout (loopSearch) or from a tree of devices
 * (outline.ts). The kinds of search that find new shapes on this layout run
 * more often than the others. Not sorted, and some look nearly the same:
 * pickVaried (variety.ts) chooses from them.
 *
 * `known` are the tracks of the other generators: a circuit that looks like
 * one of them is not new.
 */
export function circuitTracks(tiles: readonly TileRect[], laneCount: number, eights: EightKinds, name: string, corners: readonly Corners[], known: readonly TrackDef[] = []): TrackDef[] {
  // The simple loops are the best start: each search adds its own corners. A box around all devices is one more.
  const seeds: Corners[] = [boxAround(tiles), ...corners.filter((c) => c.x.length <= 10)];
  const kinds: Kind[] = [];
  for (const scale of TRACK_SCALES) {
    const road = roadFor(laneCount, scale);
    const area = areaFor(tiles, road);
    if ('kind' in area) continue;
    const map = new AreaMap(area, road);
    for (const eight of eights.cross || eights.bridge ? [false, true] : [false]) {
      for (const tree of [false, true]) {
        if (tree && !treeOutline(area, road, () => 0.5)) continue;
        kinds.push({ map, eight, tree, id: `free-${tiles.length}-s${Math.round(scale * 100)}-${eight ? 'e' : 'c'}${tree ? 't' : ''}`, spent: 0, fresh: 0 });
      }
    }
  }
  const out: TrackDef[] = [];
  if (kinds.length === 0) return out;
  const rand = random(layoutSeed(tiles, laneCount) + 77);
  const shapes = known.map(shapeOf);
  let work = 0;
  let fresh = 0;
  let eightsFound = 0;
  for (let run = 0; work < MAX_WORK && fresh < ENOUGH; run++) {
    // The kinds with the most new shapes for their work run most often. A larger
    // zoom counts more. Until there is a figure eight, its kinds count twice.
    const weights = kinds.map((k) => {
      const rate = (k.fresh + 0.25) / (k.spent + FIRST_WORK);
      return rate * rate * rate * k.map.road.scale * (k.eight && eightsFound === 0 ? 2 : 1);
    });
    let at = rand() * weights.reduce((a, b) => a + b, 0);
    const kind = kinds[Math.max(0, weights.findIndex((w) => (at -= w) < 0))] as Kind;
    const { map, eight, tree } = kind;
    const seed = tree ? treeOutline(map.area, map.road, rand) : seeds[Math.floor(rand() * seeds.length)];
    map.work = 0;
    const tracks = seed ? circuit(seed, map, nextStyle(eight, tree, rand), rand, eights, `${kind.id}${run}`, name) : [];
    const spent = Math.max(MIN_WORK, map.work);
    work += spent;
    kind.spent += spent;
    const track = tracks[0];
    if (!track) continue;
    out.push(...tracks);
    if (eight) eightsFound++;
    const shape = shapeOf(track);
    if (shapes.every((s) => shapeDistance(s, shape) >= NEW_SHAPE)) {
      kind.fresh++;
      fresh++;
    }
    shapes.push(shape);
  }
  return out;
}
