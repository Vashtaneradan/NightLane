import { lengthOf } from './course.ts';
import { trackDifficulty } from './difficulty.ts';
import { trackScale, type TrackDef } from './track.ts';

/**
 * Choice of tracks that look different (KONZEPT.md, section 7.7). The
 * generators find many tracks for one layout, and many of them are nearly the
 * same, for example ovals of different size.
 *
 * The shape of a track is its direction along the lap (turning function): the
 * sum of all turns up to each point, without the even turn of a circle. It
 * does not depend on the place, the size and the direction on the table. Two
 * shapes are compared at the best start point.
 */

/** Points of the turning function of one lap. */
const POINTS = 64;

export interface Shape {
  /** Turning function in radians, with mean 0. */
  turn: Float64Array;
  /** Mean of the squares. */
  power: number;
  eight: boolean;
}

export function shapeOf(track: TrackDef): Shape {
  const total = lengthOf(track);
  let all = 0;
  for (const s of track.segments) all += s.length * s.curvature;
  const turn = new Float64Array(POINTS);
  let seg = 0;
  let start = 0;
  let sum = 0;
  let mean = 0;
  for (let i = 0; i < POINTS; i++) {
    const u = (total * i) / POINTS;
    let s = track.segments[seg];
    while (s && u >= start + s.length && seg < track.segments.length - 1) {
      start += s.length;
      sum += s.length * s.curvature;
      s = track.segments[++seg];
    }
    const v = sum + (s ? (u - start) * s.curvature : 0) - (all * i) / POINTS;
    turn[i] = v;
    mean += v / POINTS;
  }
  let power = 0;
  for (let i = 0; i < POINTS; i++) {
    turn[i] = (turn[i] as number) - mean;
    power += ((turn[i] as number) * (turn[i] as number)) / POINTS;
  }
  return { turn, power, eight: track.crossing !== undefined };
}

/** Distance of a figure eight and a loop: always clearly different. */
const KIND_DISTANCE = 1;

/** A mirror image looks more different than the same shape at another place. */
const MIRROR_DISTANCE = 0.12;

/**
 * Difference of two shapes: the mean difference of the direction in radians,
 * at the best start point. 0 = the same shape.
 */
export function shapeDistance(a: Shape, b: Shape): number {
  if (a.eight !== b.eight) return KIND_DISTANCE;
  // Mirror image of a loop: the lap backwards with the other sign. A figure eight can also run the other way.
  const same = Math.max(match(a, b, 1, 1), a.eight ? match(a, b, 1, -1) : -Infinity);
  const mirror = Math.max(match(a, b, -1, -1), a.eight ? match(a, b, -1, 1) : -Infinity);
  const d = (m: number): number => Math.sqrt(Math.max(0, a.power + b.power - 2 * m));
  return Math.min(d(same), d(mirror) + MIRROR_DISTANCE);
}

/** Largest mean product of a and b over all start points. b has a sign and a direction (1 or −1). */
function match(a: Shape, b: Shape, sign: number, dir: number): number {
  let best = -Infinity;
  for (let shift = 0; shift < POINTS; shift++) {
    let sum = 0;
    for (let i = 0; i < POINTS; i++) sum += (a.turn[i] as number) * (b.turn[(shift + dir * i + POINTS) % POINTS] as number);
    if (sign * sum > best) best = sign * sum;
  }
  return best / POINTS;
}

/** Tracks that are nearer than this look nearly the same. */
export const MIN_SHAPE_DISTANCE = 0.45;

/**
 * On a narrow layout all tracks look a little the same. When the list has
 * fewer than FEW_TRACKS, it also takes tracks with this smaller distance.
 */
export const MIN_NARROW_DISTANCE = 0.3;
export const FEW_TRACKS = 5;

/** A larger difference than this does not count more. */
const FULL_DISTANCE = 0.8;

/**
 * Most tracks in the list for a number of devices: 8 for two, 10 for three, 12
 * for four or more. On more devices there is room for more different tracks.
 * More than 12 are too many to go through before a race.
 */
export function mostTracks(devices: number): number {
  return Math.min(12, 4 + 2 * devices);
}

/**
 * Value of a track: long and with many curves, but a smaller track must be
 * much longer (it has more room for curves) to be worth more than a larger one.
 * On a large track the road and the cars are easy to see on a phone.
 */
export function trackValue(track: TrackDef): number {
  const size = trackScale(track) * trackScale(track);
  let turns = 0;
  for (const s of track.segments) turns += Math.abs(s.length * s.curvature);
  return lengthOf(track) * size * size * (1 + 0.12 * Math.min(6, turns / Math.PI - 2));
}

/**
 * Tracks from a list that look different: the given first track, then always
 * the track with the best mix of its value and its difference to all tracks
 * before it. The list ends when all other tracks look nearly like one that it
 * already has.
 *
 * - A figure eight often comes as a crossing and as a bridge with the same
 *   shape. The list takes the two kinds in turns. At most a third are eights.
 * - When more than half of the tracks have the same difficulty, the others
 *   come first. Most long tracks are hard, and the list also needs easy ones.
 */
export function pickVaried(tracks: readonly TrackDef[], first: TrackDef | undefined, most: number): TrackDef[] {
  if (!first) return [];
  const pool = tracks.map((track) => ({ track, shape: shapeOf(track), value: trackValue(track), level: trackDifficulty(track), nearest: Infinity }));
  const out: TrackDef[] = [];
  const levels = { easy: 0, medium: 0, hard: 0 };
  const mostEights = Math.ceil(most / 3);
  let bridges = 0;
  let crosses = 0;
  let next = pool.find((c) => c.track === first);
  while (next && out.length < most) {
    const chosen = next;
    let track = chosen.track;
    if (track.crossing) {
      const wantBridge = bridges < crosses;
      if (track.crossing.bridge !== wantBridge) track = twin(track, tracks) ?? track;
      if (track.crossing?.bridge) bridges++;
      else crosses++;
    }
    out.push(track);
    levels[chosen.level]++;
    for (const c of pool) c.nearest = Math.min(c.nearest, shapeDistance(c.shape, chosen.shape));
    next = undefined;
    for (const least of out.length < FEW_TRACKS ? [MIN_SHAPE_DISTANCE, MIN_NARROW_DISTANCE] : [MIN_SHAPE_DISTANCE]) {
      let top = 0;
      for (const c of pool) {
        if (c.nearest < least || (c.shape.eight && bridges + crosses >= mostEights)) continue;
        const near = Math.min(FULL_DISTANCE, c.nearest);
        const score = c.value * near * near * (levels[c.level] > out.length / 2 ? 0.4 : 1);
        if (score > top) {
          top = score;
          next = c;
        }
      }
      if (next) break;
    }
  }
  // With only one figure eight, its other kind is the last track. In a full
  // list it takes the place of the last loop. So both kinds are in the list
  // when the host switches both on.
  if (bridges + crosses === 1) {
    const eight = out.find((t) => t.crossing);
    const other = eight && twin(eight, tracks);
    if (other) {
      if (out.length >= most) out.splice(out[out.length - 1] === eight ? out.length - 2 : out.length - 1, 1);
      out.push(other);
    }
  }
  return out;
}

/** The same figure eight as the other kind (crossing or bridge). */
function twin(track: TrackDef, tracks: readonly TrackDef[]): TrackDef | undefined {
  return tracks.find((t) => t.crossing && t.crossing.bridge !== track.crossing?.bridge && t.segments === track.segments);
}
