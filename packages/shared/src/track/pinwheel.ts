import type { TrackDef } from './track.ts';

/**
 * Finds tracks with the shape of a pinwheel: four equal arms or corners that
 * all bend to the same side (KONZEPT.md, section 7.7). Such a track can look
 * like a swastika, so no list has one.
 *
 * A pinwheel looks the same after a quarter turn, but not in a mirror. A
 * square, a circle and a plus also look the same in a mirror, so they stay.
 *
 * Only + - * / and Math.sqrt: the result is the same on every engine.
 */

/** Points along the lap that the check compares. */
const POINTS = 96;

/** Positions of the mirror, evenly over a quarter turn. */
const MIRRORS = 18;

/** A smaller mean distance than this after a quarter turn is nearly the same shape. 1 = the mean radius of the track. */
const SAME_AFTER_TURN = 0.16;

/** A pinwheel has at least this mean distance in every mirror, */
const OTHER_IN_MIRROR = 0.09;

/** and the quarter turn is nearer than this part of it. A real pinwheel has less than 0.5, other tracks have 0.7 or more. */
const TURN_TO_MIRROR = 0.88;

interface Point {
  x: number;
  y: number;
}

/** cos and sin of any angle in radians, as x and y. */
function direction(angle: number): Point {
  // The series for a 1/64 of the angle, then six times the double angle.
  const a = angle / 64;
  const q = a * a;
  let x = 1 - (q / 2) * (1 - (q / 12) * (1 - (q / 30) * (1 - q / 56)));
  let y = a * (1 - (q / 6) * (1 - (q / 20) * (1 - (q / 42) * (1 - q / 72))));
  for (let k = 0; k < 6; k++) {
    const d = x * x - y * y;
    y = 2 * x * y;
    x = d;
  }
  return { x, y };
}

/** Points of the centerline at equal distances. The middle is 0, and the track is equally wide and high. */
function pointsOf(track: TrackDef): Point[] {
  let total = 0;
  for (const s of track.segments) total += s.length;
  const step = total / POINTS;
  const out: Point[] = [];
  let x = 0;
  let y = 0;
  let heading = track.origin?.heading ?? 0;
  let s = 0;
  for (const seg of track.segments) {
    const { length, curvature } = seg;
    /** Place at a distance from the start of the segment: the chord has the direction of the middle of the arc. */
    const at = (u: number): Point => {
      const half = (u * curvature) / 2;
      const d = direction(heading + half);
      const chord = half === 0 ? u : (u * direction(half).y) / half;
      return { x: x + chord * d.x, y: y + chord * d.y };
    };
    while (out.length < POINTS && out.length * step < s + length) out.push(at(out.length * step - s));
    const end = at(length);
    x = end.x;
    y = end.y;
    heading += length * curvature;
    s += length;
  }
  let mx = 0;
  let my = 0;
  for (const p of out) {
    mx += p.x / out.length;
    my += p.y / out.length;
  }
  let wide = 1e-12;
  let high = 1e-12;
  for (const p of out) {
    wide += ((p.x - mx) * (p.x - mx)) / out.length;
    high += ((p.y - my) * (p.y - my)) / out.length;
  }
  const kx = Math.sqrt(1 / (2 * wide));
  const ky = Math.sqrt(1 / (2 * high));
  return out.map((p) => ({ x: (p.x - mx) * kx, y: (p.y - my) * ky }));
}

/** Mean distance (root of the mean square) from the changed points to the nearest points of the shape. */
function distance(shape: readonly Point[], change: (p: Point) => Point): number {
  let sum = 0;
  for (const p of shape) {
    const q = change(p);
    let best = Infinity;
    for (const o of shape) {
      const d = (q.x - o.x) * (q.x - o.x) + (q.y - o.y) * (q.y - o.y);
      if (d < best) best = d;
    }
    sum += best;
  }
  return Math.sqrt(sum / shape.length);
}

/** True for a track that looks like a pinwheel, or nearly like one. */
export function isPinwheel(track: TrackDef): boolean {
  const shape = pointsOf(track);
  const turn = distance(shape, (p) => ({ x: -p.y, y: p.x }));
  if (turn >= SAME_AFTER_TURN) return false;
  const least = Math.max(OTHER_IN_MIRROR, turn / TURN_TO_MIRROR);
  for (let k = 0; k < MIRRORS; k++) {
    const d = direction((k * Math.PI) / 2 / MIRRORS);
    if (distance(shape, (p) => ({ x: d.x * p.x + d.y * p.y, y: d.y * p.x - d.x * p.y })) < least) return false;
  }
  return true;
}
