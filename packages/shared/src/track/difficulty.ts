import { DEFAULT_PARAMS, DT } from '../sim/params.ts';
import { curvesOf, type Curve } from './elements.ts';
import { GRIP_FACTOR, trackScale, type Segment, type TrackDef } from './track.ts';

/**
 * Difficulty of a track, for the label on the track card of the lobby
 * (KONZEPT.md, section 7.8).
 *
 * The score is about the number of crashes per lap of a driver who knows the
 * track but releases the gas a little too early or too late. The weights come
 * from such test drives in the simulation, on all tracks of 15 layouts.
 */
export type Difficulty = 'easy' | 'medium' | 'hard';

/** Tracks with a lower score are easy. */
const MEDIUM_FROM = 0.45;
/** Tracks with this score or a higher one are hard. */
const HARD_FROM = 0.75;

const WEIGHTS = {
  base: -0.15,
  /** For all speed that a driver must lose in one lap, as a part of the top speed. */
  slowDown: 1.14,
  /** For each half turn (180°) of all curves together. */
  halfTurn: 0.055,
  /** For each change between left and right without a long straight between the two curves. */
  change: 0.048,
  /** For a crossing where two gliders can hit each other. */
  crossing: 0.12,
};

/** Two curves with a longer straight between them are no change of direction, in mm at zoom 1. */
const CHANGE_GAP_MM = 50;

export function trackDifficulty(track: TrackDef): Difficulty {
  const score = difficultyScore(track);
  return score < MEDIUM_FROM ? 'easy' : score < HARD_FROM ? 'medium' : 'hard';
}

/** Difficulty as a number, 0 = very easy. The zoom of the track does not change it. */
export function difficultyScore(track: TrackDef): number {
  const zoom = trackScale(track);
  const curves = curvesOf(track);
  const limits = curves.map((c) => curveSpeed(track, c, zoom));

  // The first pass finds the speed at the end of the lap, the second pass counts.
  let v = 0;
  let slowDown = 0;
  for (let pass = 0; pass < 2; pass++) {
    slowDown = 0;
    curves.forEach((c, i) => {
      const arrival = speedAfter(v, c.runUp / zoom);
      v = Math.min(arrival, limits[i] as number);
      slowDown += arrival - v;
    });
  }

  let turn = 0;
  let changes = 0;
  curves.forEach((c, i) => {
    turn += c.turn;
    const before = curves[(i + curves.length - 1) % curves.length] as Curve;
    if (c.runUp < CHANGE_GAP_MM * zoom && side(track, c) !== side(track, before)) changes++;
  });

  return (
    WEIGHTS.base +
    WEIGHTS.slowDown * (slowDown / DEFAULT_PARAMS.maxSpeed) +
    WEIGHTS.halfTurn * (turn / Math.PI) +
    WEIGHTS.change * changes +
    (track.crossing && !track.crossing.bridge ? WEIGHTS.crossing : 0)
  );
}

function side(track: TrackDef, curve: Curve): boolean {
  return (track.segments[curve.first] as Segment).curvature > 0;
}

/**
 * Highest speed for a full curve, in mm/s at zoom 1: with this speed, the slip
 * meter is full exactly at the end of the curve (KONZEPT.md, section 4.2). So a
 * short curve allows more speed than a U-turn with the same radius.
 */
function curveSpeed(track: TrackDef, curve: Curve, zoom: number): number {
  let length = 0;
  let load = 0;
  for (let i = curve.first; i <= curve.last; i++) {
    const seg = track.segments[i] as Segment;
    if (seg.curvature === 0) continue;
    const zone = track.grip?.find((g) => g.seg === i);
    length += seg.length / zoom;
    load += Math.abs(seg.length * seg.curvature) / (zone ? GRIP_FACTOR[zone.kind] : 1);
  }
  // Slip = slipFill · (v² · a − 1) · length / v = 1, with a = curvature / grip.
  const a = load / length / DEFAULT_PARAMS.grip;
  const b = 1 / (DEFAULT_PARAMS.slipFill * length);
  return (b + Math.sqrt(b * b + 4 * a)) / (2 * a);
}

/** Speed after a straight with full gas, in mm/s at zoom 1. */
function speedAfter(v: number, distance: number): number {
  const p = DEFAULT_PARAMS;
  for (let s = 0; s < distance; s += v * DT) v += (p.motorAccel * (1 - v / p.maxSpeed) - p.rollDrag * v) * DT;
  return v;
}
