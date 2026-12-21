import { length } from './lineTrack.ts';
import { trackScale, type GripZone, type Segment, type TrackDef } from './track.ts';

/**
 * Track elements that the host can switch on and off in the lobby
 * (KONZEPT.md, section 7.5).
 */
export interface TrackElements {
  /** Banked curve: more grip. */
  banked: boolean;
  /** Figure eight with a crossing where cars can hit each other. */
  cross: boolean;
  /** Figure eight with a bridge: no collisions. */
  bridge: boolean;
}

export const DEFAULT_ELEMENTS: Readonly<TrackElements> = { banked: true, cross: true, bridge: true };

export const ELEMENT_NAMES: Readonly<Record<keyof TrackElements, string>> = {
  banked: 'Steilkurve',
  cross: 'Kreuzung',
  bridge: 'Brücke',
};

/** A track longer than this gets two banked curves, in mm at zoom 1. */
const TWO_BANKED_MM = 1200;

/** A curve: consecutive arcs that turn the same way. */
export interface Curve {
  first: number;
  last: number;
  /** Total turn, in radians (absolute). */
  turn: number;
  /** Length of the straight road before the curve, in mm. */
  runUp: number;
}

/**
 * Arcs that turn the same way with a shorter straight between them are one
 * curve (for example a U-turn), in mm at zoom 1.
 */
const CURVE_GAP_MM = 40;

/** Curves of a track, in the order of the track. */
export function curvesOf(track: TrackDef): Curve[] {
  const segments = track.segments;
  const gap = CURVE_GAP_MM * trackScale(track);
  const out: Curve[] = [];
  let runUp = 0;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i] as Segment;
    if (seg.curvature === 0) {
      runUp += seg.length;
      continue;
    }
    const prev = out[out.length - 1];
    const sameCurve = prev && runUp < gap && (segments[prev.last] as Segment).curvature * seg.curvature > 0;
    const turn = Math.abs(seg.length * seg.curvature);
    if (sameCurve) {
      prev.last = i;
      prev.turn += turn;
    } else {
      out.push({ first: i, last: i, turn, runUp });
    }
    runUp = 0;
  }
  // The straight before the first curve continues from the end of the lap.
  const first = out[0];
  if (first && out.length > 0) first.runUp += runUp;
  return out;
}

/**
 * Put the switched-on elements on a track. The result is the same for the
 * same track on every device (only the order of the segments counts).
 *
 * - Banked curve: the curve with the largest turn (the longest run-up wins a
 *   tie). Long tracks get a second one.
 *
 * The figure eights (cross, bridge) are part of the track shape (lineTrack.ts).
 */
export function withElements(track: TrackDef, elements: TrackElements): TrackDef {
  if (!elements.banked) return track;
  const zoom = trackScale(track);
  const all = curvesOf(track);
  if (all.length === 0) return track;
  const grip: GripZone[] = [];
  const byTurn = [...all].sort((a, b) => b.turn - a.turn || b.runUp - a.runUp || a.first - b.first);
  const count = length(track) > TWO_BANKED_MM * zoom && all.length > 3 ? 2 : 1;
  for (const c of byTurn.slice(0, count)) {
    for (let i = c.first; i <= c.last; i++) if ((track.segments[i] as Segment).curvature !== 0) grip.push({ seg: i, kind: 'banked' });
  }
  grip.sort((a, b) => a.seg - b.seg);
  return { ...track, id: `${track.id}-e${grip.length}`, grip };
}
