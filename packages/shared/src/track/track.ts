/**
 * Track description used by the simulation.
 *
 * A track is a closed loop of segments along its centerline. Each segment has
 * a constant curvature: 0 for a straight, 1/radius for an arc. Positive
 * curvature turns left, negative curvature turns right.
 *
 * The simulation reads only lengths and curvatures. It never needs angles or
 * positions, so it does not need trigonometry.
 */

/** Width of the road in mm. All lanes share this width. */
export const TRACK_WIDTH_MM = 36;

export interface Segment {
  /** Length along the centerline in mm. */
  readonly length: number;
  /** Signed curvature in 1/mm. Positive = left turn, negative = right turn. */
  readonly curvature: number;
}

export interface TrackDef {
  readonly id: string;
  readonly name: string;
  /** Road width in mm. */
  readonly width: number;
  readonly segments: readonly Segment[];
  /**
   * Start pose of the centerline in world mm, for the display only.
   * heading in radians, 0 = +x, counterclockwise. Default: origin, heading 0.
   * The simulation never reads it.
   */
  readonly origin?: { readonly x: number; readonly y: number; readonly heading: number };
  /**
   * Lane crossings (KONZEPT.md, sections 4.4 and 7.5): in the segments from..to
   * (inclusive) of each zone, every lane crosses to the mirror side of the
   * road. With two zones, the second at half a turn (180°) after the first, all
   * lanes have the same length, and each car is back on its own side at the
   * finish line. A lane is one fixed path: a car never changes it.
   */
  readonly laneSwaps?: readonly { readonly from: number; readonly to: number }[];
  /**
   * Segments with another grip (KONZEPT.md, section 7.5): a banked curve has
   * more grip. The simulation reads the factor per lane
   * segment (Lane.grip).
   */
  readonly grip?: readonly GripZone[];
  /**
   * The track crosses itself (figure eight, KONZEPT.md, section 7.5): the
   * straights a and b cross in their middles. cos and sin give the turn from
   * the direction of a to the direction of b. On a bridge, b runs over a and
   * no car can hit another one there.
   */
  readonly crossing?: TrackCrossing;
  /**
   * Zoom of the track (KONZEPT.md, section 7.6): 1 = full size. A smaller
   * track (for example 0.7) fits on narrow devices. All lengths of the track
   * are in world mm. The simulation multiplies its speeds, forces and car
   * sizes by this factor, so a race on a small track feels the same.
   * Default 1.
   */
  readonly scale?: number;
}

/** Zoom of a track, 1 when it has none. */
export function trackScale(track: TrackDef): number {
  const s = track.scale;
  return typeof s === 'number' && Number.isFinite(s) && s > 0 ? s : 1;
}

export interface TrackCrossing {
  readonly a: number;
  readonly b: number;
  readonly cos: number;
  readonly sin: number;
  readonly bridge: boolean;
}

export type GripKind = 'banked';

export interface GripZone {
  readonly seg: number;
  readonly kind: GripKind;
}

/** Grip factor of each kind of zone. */
export const GRIP_FACTOR: Readonly<Record<GripKind, number>> = { banked: 1.5 };

export function straight(length: number): Segment {
  return { length, curvature: 0 };
}

/**
 * Arc with a radius in mm and a turn in degrees.
 * Only multiplication and division are used, so the result is the same on
 * every JavaScript engine.
 */
export function arc(radius: number, degrees: number, direction: 'left' | 'right'): Segment {
  const length = (radius * degrees * Math.PI) / 180;
  const curvature = direction === 'left' ? 1 / radius : -1 / radius;
  return { length, curvature };
}

/** Sum of length × curvature over all segments: the total turn in radians. */
export function totalTurn(track: TrackDef): number {
  let sum = 0;
  for (const seg of track.segments) sum += seg.length * seg.curvature;
  return sum;
}

export function centerlineLength(track: TrackDef): number {
  let sum = 0;
  for (const seg of track.segments) sum += seg.length;
  return sum;
}
