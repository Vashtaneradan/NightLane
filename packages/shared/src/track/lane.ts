import type { TrackDef } from './track.ts';

/**
 * One lane of a track, with a fixed lateral offset from the centerline.
 *
 * For an offset d (positive = left), a segment with centerline curvature k has
 *   lane curvature  k_d = k / (1 - d * k)
 *   lane length     L_d = L * (1 - d * k)
 * These are the formulas from KONZEPT.md, section 4.4.
 */
export interface Lane {
  readonly index: number;
  /** Lateral offset from the centerline in mm. Positive = left. */
  readonly offset: number;
  /** Lane position s where each segment starts, in mm. */
  readonly segStart: readonly number[];
  /** Lane length of each segment, in mm. */
  readonly segLength: readonly number[];
  /** Signed lane curvature of each segment, in 1/mm. */
  readonly curvature: readonly number[];
  /**
   * Lane curvature divided by centerline curvature for each segment, 1 / (1 - d * k).
   * Greater than 1 on the inner side of a curve, 1 on a straight.
   * Used to balance the grip between the lanes (KONZEPT.md, section 4.4).
   */
  readonly tightness: readonly number[];
  /** Length of one lap on this lane, in mm. */
  readonly length: number;
}

export function buildLane(track: TrackDef, index: number, offset: number): Lane {
  const segStart: number[] = [];
  const segLength: number[] = [];
  const curvature: number[] = [];
  const tightness: number[] = [];
  let s = 0;
  for (const seg of track.segments) {
    const factor = 1 - offset * seg.curvature;
    if (factor <= 0) {
      throw new Error(`Lane offset ${offset} mm is outside the radius of a curve on track ${track.id}`);
    }
    segStart.push(s);
    const length = seg.length * factor;
    segLength.push(length);
    curvature.push(seg.curvature / factor);
    tightness.push(1 / factor);
    s += length;
  }
  return { index, offset, segStart, segLength, curvature, tightness, length: s };
}

/**
 * Lateral offsets for laneCount lanes that share the road width.
 * Lane 0 is the leftmost lane. On a track that turns left in total, this is
 * the inner lane.
 */
export function laneOffsets(laneCount: number, width: number): number[] {
  const laneWidth = width / laneCount;
  const offsets: number[] = [];
  for (let i = 0; i < laneCount; i++) {
    offsets.push(width / 2 - laneWidth * (i + 0.5));
  }
  return offsets;
}

export function buildLanes(track: TrackDef, laneCount: number): Lane[] {
  return laneOffsets(laneCount, track.width).map((offset, i) => buildLane(track, i, offset));
}

/**
 * Index of the segment that contains lane position s.
 * s must be in [0, lane.length).
 */
export function segmentIndexAt(lane: Lane, s: number): number {
  const starts = lane.segStart;
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((starts[mid] as number) <= s) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Signed lane curvature at lane position s. */
export function curvatureAt(lane: Lane, s: number): number {
  return lane.curvature[segmentIndexAt(lane, s)] as number;
}
