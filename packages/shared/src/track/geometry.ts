/**
 * Track geometry for display only.
 *
 * This file uses Math.sin and Math.cos. The simulation must never import it,
 * because these functions can give slightly different results on different
 * engines (KONZEPT.md, section 3.5). Small differences do not matter for
 * drawing.
 */
import type { Lane } from './lane.ts';
import { segmentIndexAt } from './lane.ts';
import type { TrackDef } from './track.ts';

export interface Pose {
  x: number;
  y: number;
  /** Direction of travel in radians. 0 = +x, counterclockwise, y points up. */
  heading: number;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export class TrackGeometry {
  readonly track: TrackDef;
  /** Centerline pose at the start of each segment. */
  readonly segStartPose: readonly Pose[];
  /** Centerline distance where each segment starts. */
  readonly segStartU: readonly number[];
  /** Pose after the last segment. On a closed track it is equal to the first pose. */
  readonly endPose: Pose;

  constructor(track: TrackDef, start: Pose = track.origin ?? { x: 0, y: 0, heading: 0 }) {
    this.track = track;
    const poses: Pose[] = [];
    const us: number[] = [];
    let pose = { ...start };
    let u = 0;
    for (const seg of track.segments) {
      poses.push(pose);
      us.push(u);
      pose = advance(pose, seg.length, seg.curvature);
      u += seg.length;
    }
    this.segStartPose = poses;
    this.segStartU = us;
    this.endPose = pose;
  }

  /** Pose on the centerline at distance u inside segment i. */
  centerPose(i: number, uInSegment: number): Pose {
    const seg = this.track.segments[i];
    const p = this.segStartPose[i];
    if (!seg || !p) throw new Error(`No segment ${i}`);
    return advance(p, uInSegment, seg.curvature);
  }

  /** Pose of a point on a lane at lane position s. */
  lanePose(lane: Lane, s: number): Pose {
    let pos = s % lane.length;
    if (pos < 0) pos += lane.length;
    const i = segmentIndexAt(lane, pos);
    const seg = this.track.segments[i];
    if (!seg) throw new Error(`No segment ${i}`);
    const factor = 1 - lane.offset * seg.curvature;
    const u = (pos - (lane.segStart[i] as number)) / factor;
    return offsetPose(this.centerPose(i, u), lane.offset);
  }

  /**
   * Points along a line with a lateral offset from the centerline,
   * one point about every step mm. The line is closed: the last point is the
   * first point again.
   */
  sampleOffsetLine(offset: number, step = 2): Pose[] {
    const out: Pose[] = [];
    this.track.segments.forEach((seg, i) => {
      const n = Math.max(1, Math.ceil(seg.length / step));
      for (let k = 0; k < n; k++) {
        out.push(offsetPose(this.centerPose(i, (seg.length * k) / n), offset));
      }
    });
    out.push(offsetPose(this.endPose, offset));
    return out;
  }

  bounds(margin = 0): Bounds {
    const half = this.track.width / 2;
    const b: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const offset of [-half, half]) {
      for (const p of this.sampleOffsetLine(offset, 4)) {
        b.minX = Math.min(b.minX, p.x);
        b.minY = Math.min(b.minY, p.y);
        b.maxX = Math.max(b.maxX, p.x);
        b.maxY = Math.max(b.maxY, p.y);
      }
    }
    b.minX -= margin;
    b.minY -= margin;
    b.maxX += margin;
    b.maxY += margin;
    return b;
  }
}

/** Move along a path with constant curvature. */
export function advance(p: Pose, length: number, curvature: number): Pose {
  if (curvature === 0) {
    return { x: p.x + length * Math.cos(p.heading), y: p.y + length * Math.sin(p.heading), heading: p.heading };
  }
  const heading = p.heading + length * curvature;
  return {
    x: p.x + (Math.sin(heading) - Math.sin(p.heading)) / curvature,
    y: p.y - (Math.cos(heading) - Math.cos(p.heading)) / curvature,
    heading,
  };
}

/** Move a pose sideways. Positive offset = left of the direction of travel. */
export function offsetPose(p: Pose, offset: number): Pose {
  return { x: p.x - offset * Math.sin(p.heading), y: p.y + offset * Math.cos(p.heading), heading: p.heading };
}
