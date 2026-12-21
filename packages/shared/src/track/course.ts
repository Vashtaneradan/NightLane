import type { Box, TileRect } from '../layout/layout.ts';
import { inArea, type Area, type Road } from './area.ts';
import { crossings, type EightKinds, type Part } from './lineTrack.ts';
import { straight, type Segment, type TrackDef } from './track.ts';

/**
 * Parts of a track before it is a TrackDef: pieces with a length and a turn,
 * their trace on the table, the checks, and the start (KONZEPT.md, section
 * 7.6). Used by both track generators: loopTrack.ts and circuitTrack.ts. Only
 * + - * / and Math.sqrt.
 */

/** A start area this far from the device edges is good enough, at full size, in mm. */
const MARGIN_GOOD_MM = 25;

/** Step between two points of the centerline for the checks, in mm. */
const STEP_MM = 2;

/** cos and sin of a turn, and tan of half the turn. */
export const TURNS: Readonly<Record<number, { cos: number; sin: number; tanHalf: number }>> = {
  90: { cos: 0, sin: 1, tanHalf: 1 },
  60: { cos: 0.5, sin: Math.sqrt(3) / 2, tanHalf: 1 / Math.sqrt(3) },
  45: { cos: Math.sqrt(0.5), sin: Math.sqrt(0.5), tanHalf: Math.sqrt(2) - 1 },
};

/** Corners of a closed line, in order. Edge k goes from corner k to corner k + 1. */
export interface Corners {
  readonly x: readonly number[];
  readonly y: readonly number[];
}

/** A straight (sign 0) or a curve of a loop, before it is a track. */
export interface Piece {
  length: number;
  /** Radius of a curve, 0 on a straight. */
  r: number;
  /** cos and sin of the turn of a curve (the turn is less than half a circle). */
  cos: number;
  sin: number;
  /** +1 turns left, −1 turns right, 0 is a straight. */
  sign: number;
  /** Part of the X of a figure eight: 1 = a bend, 2 = a diagonal, 3 = the straight before or after a diagonal. */
  x?: number;
}

export interface Pose {
  x: number;
  y: number;
  hx: number;
  hy: number;
}

export interface Sample {
  x: number;
  y: number;
  /** Distance along the centerline from the start. */
  s: number;
  piece: number;
}

export const line = (length: number): Piece => ({ length, r: 0, cos: 1, sin: 0, sign: 0 });
export const curve = (r: number, deg: number, sign: number, x?: number): Piece => {
  const t = TURNS[deg] as { cos: number; sin: number };
  const p: Piece = { length: (r * deg * Math.PI) / 180, r, cos: t.cos, sin: t.sin, sign };
  if (x !== undefined) p.x = x;
  return p;
};

/**
 * Angle in radians (0 to π) from its cos and sin (sin ≥ 0). Halves the angle
 * three times, then the series of arctan: exact to about 1e-15 and the same on
 * every engine.
 */
export function angleOf(cos: number, sin: number): number {
  // tan of half the angle, in a form without a division by 0.
  let t = cos > 0 ? sin / (1 + cos) : 1;
  if (cos <= 0) {
    // Angle = 90° + rest: the rest has cos = sin and sin = −cos.
    return Math.PI / 2 + angleOf(Math.max(sin, 1e-300), -cos);
  }
  for (let k = 0; k < 2; k++) t = t / (1 + Math.sqrt(1 + t * t));
  const q = t * t;
  let sum = 0;
  for (let k = 21; k >= 1; k -= 2) sum = 1 / k - q * sum;
  return 8 * t * sum;
}

/** A curve of radius r with any turn below 180°, from the cos and sin of the turn. */
export const bend = (r: number, cos: number, sin: number, sign: number): Piece => ({ length: r * angleOf(cos, sin), r, cos, sin, sign });

/** Points along the pieces, about every STEP_MM, and the pose at the start of each piece. */
export function trace(pieces: readonly Piece[], start: Pose): { samples: Sample[]; starts: Pose[]; end: Pose; total: number } {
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
      const sg = p.sign;
      const cx = pose.x - sg * p.r * pose.hy;
      const cy = pose.y + sg * p.r * pose.hx;
      const vx = pose.x - cx;
      const vy = pose.y - cy;
      // Small equal turns: halve the angle until a step is short enough.
      let c = p.cos;
      let sn = p.sin;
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
      const ex = vx * p.cos - sg * vy * p.sin;
      const ey = sg * vx * p.sin + vy * p.cos;
      pose = {
        x: cx + ex,
        y: cy + ey,
        hx: pose.hx * p.cos - sg * pose.hy * p.sin,
        hy: sg * pose.hx * p.sin + pose.hy * p.cos,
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
export function roadFits(samples: readonly Sample[], total: number, pieces: readonly Piece[], area: Area, road: Road, xMid?: { x: number; y: number; rho: number }): boolean {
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

/** Places for the start on the straights, the best first: far from the device edges, then near the middle of a long straight. */
export function startPlaces(pieces: readonly Piece[], starts: readonly Pose[], area: Area, road: Road): { piece: number; at: number }[] {
  const out: { piece: number; at: number; score: number }[] = [];
  const good = MARGIN_GOOD_MM * road.scale;
  pieces.forEach((p, k) => {
    if (p.sign !== 0 || p.x === 1 || p.x === 2) return;
    const pose = starts[k] as Pose;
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
export function fromPlace(pieces: readonly Piece[], k: number, at: number): Piece[] {
  const p = pieces[k] as Piece;
  return [{ ...p, length: p.length - at }, ...pieces.slice(k + 1), ...pieces.slice(0, k), { ...p, length: at }].filter((q) => q.length > 1e-9);
}

function heading(pose: Pose): number {
  const right = angleOf(pose.hx, Math.abs(pose.hy));
  return pose.hy < 0 ? 2 * Math.PI - right : right;
}

const toSegment = (p: Piece): Segment => (p.sign === 0 ? straight(p.length) : { length: p.length, curvature: p.sign > 0 ? 1 / p.r : -1 / p.r });

/** A track around the loop with two lane crossings (KONZEPT.md, section 4.4). null when no start or no crossings fit. */
export function loopTrack(pieces: readonly Piece[], starts: readonly Pose[], area: Area, road: Road, id: string, name: string): TrackDef | null {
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

/** Tracks of a figure eight: the start on a straight, the crossing (and the bridge) on the two diagonals. */
export function eightFrom(pieces: readonly Piece[], starts: readonly Pose[], area: Area, road: Road, eights: EightKinds, id: string, name: string): TrackDef[] {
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

/** Random numbers from a seed (mulberry32): the same layout gives the same tracks. */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function lengthOf(track: TrackDef): number {
  let sum = 0;
  for (const s of track.segments) sum += s.length;
  return sum;
}

/** Seed of the random numbers for a layout: the same layout always gives the same tracks. */
export function layoutSeed(tiles: readonly TileRect[], laneCount: number): number {
  return hash(layoutKey(tiles, laneCount));
}

/** Text with all sizes and places of a layout that change its tracks. */
export function layoutKey(tiles: readonly TileRect[], laneCount: number): string {
  return `${laneCount}|${tiles.map((t) => [t.x, t.y, t.w, t.h, t.frameX ?? 0, t.frameY ?? 0].map((v) => v.toFixed(2)).join(',')).join(';')}`;
}
