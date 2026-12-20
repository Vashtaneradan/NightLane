import { GRIP_FACTOR, type TrackDef } from './track.ts';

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
  /** Mean lateral offset in each segment. Differs from offset only in the lane crossings. */
  readonly segOffset: readonly number[];
  /** Lane crossing zones in centerline mm. Empty when the track has none. */
  readonly swaps: readonly SwapZone[];
  /** Centerline distance where each segment starts, in mm. */
  readonly centerStart: readonly number[];
  /** Grip factor of each segment: 1, or the factor of a banked curve or a slick spot (TrackDef.grip). */
  readonly grip: readonly number[];
}

export interface SwapZone {
  readonly from: number;
  readonly to: number;
  /** Centerline distance where the zone starts, and its length, in mm. */
  readonly startU: number;
  readonly length: number;
}

/** Lane crossing zones of a track, in centerline mm. */
export function swapZones(track: TrackDef): SwapZone[] {
  return (track.laneSwaps ?? []).map((z) => {
    let startU = 0;
    let length = 0;
    track.segments.forEach((seg, i) => {
      if (i < z.from) startU += seg.length;
      else if (i <= z.to) length += seg.length;
    });
    return { from: z.from, to: z.to, startU, length };
  });
}

/** Smooth step from 0 to 1, with zero slope at both ends. */
export function swapCurve(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Integral of swapCurve from 0 to t. */
function swapCurveIntegral(t: number): number {
  return t * t * t - (t * t * t * t) / 2;
}

export function buildLane(track: TrackDef, index: number, offset: number): Lane {
  const segStart: number[] = [];
  const segLength: number[] = [];
  const curvature: number[] = [];
  const tightness: number[] = [];
  const segOffset: number[] = [];
  const centerStart: number[] = [];
  const swaps = swapZones(track);
  let s = 0;
  let u = 0;
  // Offset before the current or next crossing. Each crossing turns it to the other side.
  let side = offset;
  let z = 0;
  track.segments.forEach((seg, i) => {
    let zone = swaps[z];
    while (zone && i > zone.to) {
      side = -side;
      z++;
      zone = swaps[z];
    }
    let mean = side;
    if (zone && i >= zone.from) {
      // Mean offset in this part of the crossing: side - 2 · side · mean of the curve.
      const t0 = (u - zone.startU) / zone.length;
      const t1 = (u + seg.length - zone.startU) / zone.length;
      const meanCurve = (swapCurveIntegral(t1) - swapCurveIntegral(t0)) / (t1 - t0);
      mean = side - 2 * side * meanCurve;
    }
    const factor = 1 - mean * seg.curvature;
    if (factor <= 0) {
      throw new Error(`Lane offset ${mean} mm is outside the radius of a curve on track ${track.id}`);
    }
    segStart.push(s);
    centerStart.push(u);
    segOffset.push(mean);
    const length = seg.length * factor;
    segLength.push(length);
    curvature.push(seg.curvature / factor);
    tightness.push(1 / factor);
    s += length;
    u += seg.length;
  });
  const grip = track.segments.map(() => 1);
  for (const zone of track.grip ?? []) if (zone.seg >= 0 && zone.seg < grip.length) grip[zone.seg] = GRIP_FACTOR[zone.kind];
  return { index, offset, segStart, segLength, curvature, tightness, length: s, segOffset, swaps, centerStart, grip };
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
