import { length } from './lineTrack.ts';
import type { GripZone, Segment, TrackDef } from './track.ts';

/**
 * Track elements that the host can switch on and off in the lobby
 * (KONZEPT.md, section 7.5).
 */
export interface TrackElements {
  /** Banked curve: more grip. */
  banked: boolean;
  /** Slick spot (puddle) at the start of a curve: less grip. */
  slick: boolean;
  /** Figure eight with a crossing where cars can hit each other. */
  cross: boolean;
  /** Figure eight with a bridge: no collisions. */
  bridge: boolean;
}

export const DEFAULT_ELEMENTS: Readonly<TrackElements> = { banked: true, slick: true, cross: true, bridge: true };

export const ELEMENT_NAMES: Readonly<Record<keyof TrackElements, string>> = {
  banked: 'Steilkurve',
  slick: 'Pfütze',
  cross: 'Kreuzung',
  bridge: 'Brücke',
};

/** Length of a slick spot along the centerline, in mm. At most this, and at most 60 % of its curve. */
const SLICK_MM = 30;
/** A track longer than this gets two banked curves, in mm. */
const TWO_BANKED_MM = 1200;

/** A curve: consecutive arcs that turn the same way. */
interface Curve {
  first: number;
  last: number;
  /** Total turn, in radians (absolute). */
  turn: number;
  /** Length of the straight road before the curve, in mm. */
  runUp: number;
}

/** Arcs that turn the same way with a shorter straight between them are one curve (for example a U-turn), in mm. */
const CURVE_GAP_MM = 40;

/** Curves of a track, in the order of the track. */
function curves(segments: readonly Segment[]): Curve[] {
  const out: Curve[] = [];
  let runUp = 0;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i] as Segment;
    if (seg.curvature === 0) {
      runUp += seg.length;
      continue;
    }
    const prev = out[out.length - 1];
    const sameCurve = prev && runUp < CURVE_GAP_MM && (segments[prev.last] as Segment).curvature * seg.curvature > 0;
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
 * - Slick spot: the first part of the curve after the longest straight,
 *   where the cars come fast. It is never in a banked curve.
 */
export function withElements(track: TrackDef, elements: TrackElements): TrackDef {
  if (!elements.banked && !elements.slick) return track;
  const all = curves(track.segments);
  if (all.length === 0) return track;
  const zones: { seg: number; kind: 'banked' | 'slick' }[] = [];
  const banked = new Set<Curve>();
  if (elements.banked) {
    const byTurn = [...all].sort((a, b) => b.turn - a.turn || b.runUp - a.runUp || a.first - b.first);
    const count = length(track) > TWO_BANKED_MM && all.length > 3 ? 2 : 1;
    for (const c of byTurn.slice(0, count)) banked.add(c);
    for (const c of banked) {
      for (let i = c.first; i <= c.last; i++) if ((track.segments[i] as Segment).curvature !== 0) zones.push({ seg: i, kind: 'banked' });
    }
  }
  let split = -1;
  let slickLength = 0;
  if (elements.slick) {
    const free = all.filter((c) => !banked.has(c));
    const fast = [...free].sort((a, b) => b.runUp - a.runUp || a.first - b.first)[0];
    if (fast) {
      const arc = track.segments[fast.first] as Segment;
      split = fast.first;
      slickLength = Math.min(SLICK_MM, 0.6 * arc.length);
    }
  }
  if (split < 0) {
    return { ...track, id: `${track.id}-e${zones.length}`, grip: zones };
  }
  // Split the first arc of the slick curve: the slick spot, then the rest of the arc.
  const segments: Segment[] = [];
  track.segments.forEach((seg, i) => {
    if (i === split) {
      segments.push({ length: slickLength, curvature: seg.curvature }, { length: seg.length - slickLength, curvature: seg.curvature });
    } else {
      segments.push(seg);
    }
  });
  const shift = (i: number) => (i > split ? i + 1 : i);
  const grip: GripZone[] = zones.map((z) => ({ seg: shift(z.seg), kind: z.kind }));
  grip.push({ seg: split, kind: 'slick' });
  grip.sort((a, b) => a.seg - b.seg);
  return {
    ...track,
    id: `${track.id}-e${grip.length}`,
    segments,
    grip,
    ...(track.laneSwaps ? { laneSwaps: track.laneSwaps.map((z) => ({ from: shift(z.from), to: shift(z.to) })) } : {}),
    ...(track.crossing ? { crossing: { ...track.crossing, a: shift(track.crossing.a), b: shift(track.crossing.b) } } : {}),
  };
}
