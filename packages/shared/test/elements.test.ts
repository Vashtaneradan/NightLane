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

  it('puts a banked curve on a track without changing its shape', () => {
    const track = withElements(base, { ...DEFAULT_ELEMENTS, banked: true });
    const kinds = (track.grip ?? []).map((z) => z.kind);
    expect(kinds).toContain('banked');
    expect(track.segments).toEqual(base.segments);
    expect(totalTurn(track)).toBeCloseTo(totalTurn(base), 9);
    // The banked curve is on arcs, and the lane crossings stay on straights.
    for (const z of track.grip ?? []) expect(track.segments[z.seg]!.curvature).not.toBe(0);
    for (const z of track.laneSwaps ?? []) for (let i = z.from; i <= z.to; i++) expect(track.segments[i]!.curvature).toBe(0);
    const lanes = buildLanes(track, 3);
    for (const lane of lanes) expect(lane.length).toBeCloseTo(lanes[0]!.length, 6);
    expect(track.id).not.toBe(base.id);
  });

  it('changes the grip of the lanes by the factor of the zone', () => {
    const track = withElements(base, { ...DEFAULT_ELEMENTS, banked: true });
    const lane = buildLanes(track, 3)[1]!;
    const plain = buildLanes(base, 3)[1]!;
    const banked = track.grip!.find((z) => z.kind === 'banked')!.seg;
    expect(lane.grip[banked]).toBe(GRIP_FACTOR.banked);
    expect(laneGrip(DEFAULT_PARAMS, lane, banked)).toBeCloseTo(laneGrip(DEFAULT_PARAMS, plain, banked) * GRIP_FACTOR.banked, 9);
  });

  it('changes nothing when the banked curve is off', () => {
    expect(withElements(base, { ...DEFAULT_ELEMENTS, banked: false })).toBe(base);
  });

  it('lets a car keep a speed on a banked curve where it crashes without it', () => {
    // Constant gas on a circle with a speed above the grip limit.
    const circle: TrackDef = { id: 'circle', name: 'circle', width: 20, segments: [{ length: 100, curvature: 1 / 60 }, { length: 277, curvature: 1 / 60 }] };
    const banked: TrackDef = { ...circle, id: 'banked', grip: [{ seg: 0, kind: 'banked' }, { seg: 1, kind: 'banked' }] };
    const crashes = (track: TrackDef) => {
      const ctx = createContext(track, 1, { ...DEFAULT_PARAMS, assistMax: 0 });
      const state = createWorld(ctx);
      const vMax = Math.sqrt(DEFAULT_PARAMS.grip * 60) * 1.1;
      for (let t = 0; t < 2400; t++) step(ctx, state, [state.cars[0]!.v < vMax]);
      return state.cars[0]!.crashes;
    };
    expect(crashes(circle)).toBeGreaterThan(0);
    expect(crashes(banked)).toBe(0);
  });
});
