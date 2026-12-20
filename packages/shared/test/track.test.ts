import { describe, expect, it } from 'vitest';
import {
  buildLane,
  buildLanes,
  centerlineLength,
  curvatureAt,
  laneOffsets,
  segmentIndexAt,
  TEST_TRACK,
  totalTurn,
  TrackGeometry,
} from '../src/index.ts';

describe('test track', () => {
  it('turns 360° in total', () => {
    expect(totalTurn(TEST_TRACK)).toBeCloseTo(2 * Math.PI, 12);
  });

  it('is a closed loop', () => {
    const geo = new TrackGeometry(TEST_TRACK);
    const start = geo.segStartPose[0]!;
    expect(geo.endPose.x).toBeCloseTo(start.x, 9);
    expect(geo.endPose.y).toBeCloseTo(start.y, 9);
    expect(geo.endPose.heading - start.heading).toBeCloseTo(2 * Math.PI, 9);
  });

  it('keeps the inner lane of 6 lanes on a usable radius', () => {
    for (const lane of buildLanes(TEST_TRACK, 6)) {
      for (const k of lane.curvature) {
        expect(Math.abs(k)).toBeLessThan(1 / 15);
      }
    }
  });
});

describe('lanes', () => {
  it('spreads the lanes evenly over the road width', () => {
    expect(laneOffsets(2, 36)).toEqual([9, -9]);
    expect(laneOffsets(6, 36)).toEqual([15, 9, 3, -3, -9, -15]);
  });

  it('makes lanes 2π · distance shorter towards the inside (KONZEPT 4.4)', () => {
    const outer = buildLane(TEST_TRACK, 0, -6);
    const inner = buildLane(TEST_TRACK, 1, 6);
    expect(outer.length - inner.length).toBeCloseTo(2 * Math.PI * 12, 9);
    expect(buildLane(TEST_TRACK, 0, 0).length).toBeCloseTo(centerlineLength(TEST_TRACK), 9);
  });

  it('uses κ / (1 − d·κ) as lane curvature', () => {
    const lane = buildLane(TEST_TRACK, 0, 10);
    // Segment 1 is the 180° left turn with radius 60.
    expect(lane.curvature[1]).toBeCloseTo(1 / 50, 12);
    // Segment 3 is a right turn with radius 60: on the left side the radius gets bigger.
    expect(lane.curvature[3]).toBeCloseTo(-1 / 70, 12);
  });

  it('finds the segment for a lane position', () => {
    const lane = buildLane(TEST_TRACK, 0, 0);
    expect(segmentIndexAt(lane, 0)).toBe(0);
    expect(segmentIndexAt(lane, 259.9)).toBe(0);
    expect(segmentIndexAt(lane, 260)).toBe(1);
    expect(segmentIndexAt(lane, lane.length - 0.001)).toBe(TEST_TRACK.segments.length - 1);
    expect(curvatureAt(lane, 300)).toBeCloseTo(1 / 60, 12);
  });

  it('puts lane poses on the correct side of the centerline', () => {
    const geo = new TrackGeometry(TEST_TRACK);
    const left = buildLane(TEST_TRACK, 0, 10);
    const p = geo.lanePose(left, 100);
    expect(p.x).toBeCloseTo(100, 9);
    expect(p.y).toBeCloseTo(10, 9);
  });
});
