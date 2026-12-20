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
  /** Mean lateral offset in each segment. Differs from offset only in the lane swap. */
  readonly segOffset: readonly number[];
  /** Offset at the end of the lap: -offset with a lane swap, else offset. */
  readonly endOffset: number;
  /** Lane of the car in the next lap: the mirror lane with a lane swap, else this lane. */
  readonly next: number;
  /** Lane swap zone in centerline mm, or null. */
  readonly swap: { readonly from: number; readonly to: number; readonly startU: number; readonly length: number } | null;
}

/** Smooth step from 0 to 1, with zero slope at both ends. */
export function swapCurve(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Integral of swapCurve from 0 to t. */
function swapCurveIntegral(t: number): number {
  return t * t * t - (t * t * t * t) / 2;
}

export function buildLane(track: TrackDef, index: number, offset: number, laneCount = 0): Lane {
  const segStart: number[] = [];
  const segLength: number[] = [];
  const curvature: number[] = [];
  const tightness: number[] = [];
  const segOffset: number[] = [];
  const zone = track.laneSwap;
  let swap: Lane['swap'] = null;
  if (zone) {
    let startU = 0;
    let length = 0;
    track.segments.forEach((seg, i) => {
      if (i < zone.from) startU += seg.length;
      else if (i <= zone.to) length += seg.length;
    });
    swap = { from: zone.from, to: zone.to, startU, length };
  }
  const endOffset = swap ? -offset : offset;
  let s = 0;
  let u = 0;
  track.segments.forEach((seg, i) => {
    let mean = offset;
    if (swap && i > swap.to) {
      mean = endOffset;
    } else if (swap && i >= swap.from) {
      // Mean offset in this part of the swap: offset + (endOffset - offset) · mean of the curve.
      const t0 = (u - swap.startU) / swap.length;
      const t1 = (u + seg.length - swap.startU) / swap.length;
      const meanCurve = (swapCurveIntegral(t1) - swapCurveIntegral(t0)) / (t1 - t0);
      mean = offset + (endOffset - offset) * meanCurve;
    }
    const factor = 1 - mean * seg.curvature;
    if (factor <= 0) {
      throw new Error(`Lane offset ${mean} mm is outside the radius of a curve on track ${track.id}`);
    }
    segStart.push(s);
    segOffset.push(mean);
    const length = seg.length * factor;
    segLength.push(length);
    curvature.push(seg.curvature / factor);
    tightness.push(1 / factor);
    s += length;
    u += seg.length;
  });
  const next = swap && laneCount > 0 ? laneCount - 1 - index : index;
  return { index, offset, segStart, segLength, curvature, tightness, length: s, segOffset, endOffset, next, swap };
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
  return laneOffsets(laneCount, track.width).map((offset, i) => buildLane(track, i, offset, laneCount));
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
