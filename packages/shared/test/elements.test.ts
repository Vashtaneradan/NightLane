import { describe, expect, it } from 'vitest';
import {
  buildLanes,
  createContext,
  createWorld,
  DEFAULT_ELEMENTS,
  DEFAULT_PARAMS,
  GRIP_FACTOR,
  laneGrip,
  lineLayout,
  lineTracks,
  step,
  totalTurn,
  withElements,
  type DeviceSetup,
  type TrackDef,
} from '../src/index.ts';

const phone = (tile: number): DeviceSetup => ({ tile, rotation: 0, widthPx: 390, heightPx: 844, mmPerPx: 0.16 });

describe('track elements', () => {
  const base = lineTracks(lineLayout([0, 1, 2].map(phone)), 3)[0] as TrackDef;

  it('puts a banked curve and a slick spot on a track without changing its shape', () => {
    const track = withElements(base, { ...DEFAULT_ELEMENTS, banked: true, slick: true });
    const kinds = (track.grip ?? []).map((z) => z.kind);
    expect(kinds).toContain('banked');
    expect(kinds.filter((k) => k === 'slick')).toHaveLength(1);
    expect(totalTurn(track)).toBeCloseTo(totalTurn(base), 9);
    const sum = (t: TrackDef) => t.segments.reduce((a, s) => a + s.length, 0);
    expect(sum(track)).toBeCloseTo(sum(base), 9);
    // The slick spot is on a curve, not in a banked curve, and the lane crossings stay on straights.
    for (const z of track.grip ?? []) expect(track.segments[z.seg]!.curvature).not.toBe(0);
    for (const z of track.laneSwaps ?? []) for (let i = z.from; i <= z.to; i++) expect(track.segments[i]!.curvature).toBe(0);
    const lanes = buildLanes(track, 3);
    for (const lane of lanes) expect(lane.length).toBeCloseTo(lanes[0]!.length, 6);
    expect(track.id).not.toBe(base.id);
  });

  it('changes the grip of the lanes by the factor of the zone', () => {
    const track = withElements(base, { ...DEFAULT_ELEMENTS, banked: true, slick: true });
    const lane = buildLanes(track, 3)[1]!;
    const plain = buildLanes(base, 3)[1]!;
    const slick = track.grip!.find((z) => z.kind === 'slick')!.seg;
    expect(lane.grip[slick]).toBe(GRIP_FACTOR.slick);
    expect(laneGrip(DEFAULT_PARAMS, lane, slick)).toBeCloseTo(laneGrip(DEFAULT_PARAMS, plain, slick) * GRIP_FACTOR.slick, 9);
    const banked = track.grip!.find((z) => z.kind === 'banked')!.seg;
    expect(lane.grip[banked]).toBe(GRIP_FACTOR.banked);
  });

  it('changes nothing when all elements are off', () => {
    expect(withElements(base, { ...DEFAULT_ELEMENTS, banked: false, slick: false })).toBe(base);
  });

  it('lets a car crash on a slick curve where it does not crash without it', () => {
    // Constant gas on a circle with a speed just below the grip limit.
    const circle: TrackDef = { id: 'circle', name: 'circle', width: 20, segments: [{ length: 100, curvature: 1 / 60 }, { length: 277, curvature: 1 / 60 }] };
    const slick: TrackDef = { ...circle, id: 'slick', grip: [{ seg: 0, kind: 'slick' }, { seg: 1, kind: 'slick' }] };
    const crashes = (track: TrackDef) => {
      const ctx = createContext(track, 1, { ...DEFAULT_PARAMS, assistMax: 0 });
      const state = createWorld(ctx);
      const vMax = Math.sqrt(DEFAULT_PARAMS.grip * 60) * 0.95;
      for (let t = 0; t < 2400; t++) step(ctx, state, [state.cars[0]!.v < vMax]);
      return state.cars[0]!.crashes;
    };
    expect(crashes(circle)).toBe(0);
    expect(crashes(slick)).toBeGreaterThan(0);
  });
});
