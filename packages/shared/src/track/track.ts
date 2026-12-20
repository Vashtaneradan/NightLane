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
   * Lane swap (KONZEPT.md, sections 4.4 and 7.5): in the segments from..to
   * (inclusive) each lane crosses to the mirror side of the road, so the inner
   * lane becomes the outer lane. The zone must lie symmetric around the point
   * where the track has made half of its total turn. Then all lanes have the
   * same length. A car changes to the mirror lane at each lap.
   */
  readonly laneSwap?: { readonly from: number; readonly to: number };
}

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
