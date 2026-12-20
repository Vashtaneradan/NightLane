import { lineCore, type TileRect } from '../layout/layout.ts';
import { laneOffsets } from './lane.ts';
import { arc, straight, TRACK_WIDTH_MM, type Segment, type TrackDef } from './track.ts';

/** Distance from the road to the outer screen edges, in mm. Keeps the road away from round corners. */
export const EDGE_MARGIN_MM = 6;
/** Smallest radius of the innermost lane, in mm. */
export const MIN_LANE_RADIUS_MM = 20;
/** Largest corner radius of the generated loop, in mm. */
export const MAX_CORNER_RADIUS_MM = 60;

export type TrackPlan = { ok: true; track: TrackDef } | { ok: false; reason: string };

/**
 * Track for the template "Eine Linie" (KONZEPT.md, section 7.2): a long loop
 * with round corners over all devices. The loop stays inside the part of the
 * line that is on a screen at each x, with a margin to the outer edges.
 *
 * The loop turns left (counterclockwise). It starts in the middle of the lower
 * straight, so lane 0 is the inner lane.
 *
 * The variation with hairpins and chicanes follows in M3.
 */
export function lineTrack(tiles: readonly TileRect[], laneCount: number, width = TRACK_WIDTH_MM): TrackPlan {
  if (tiles.length === 0) return { ok: false, reason: 'Kein Gerät in der Vorlage.' };
  const core = lineCore(tiles);
  const half = width / 2;
  // Half size of the centerline loop.
  const a = (core.maxX - core.minX) / 2 - EDGE_MARGIN_MM - half;
  const b = (core.maxY - core.minY) / 2 - EDGE_MARGIN_MM - half;
  const offsets = laneOffsets(Math.max(1, laneCount), width);
  const innerOffset = Math.max(...offsets.map((o) => (o < 0 ? -o : o)));
  const minRadius = Math.max(MIN_LANE_RADIUS_MM + innerOffset, half + 5);

  if (b < minRadius) {
    return {
      ok: false,
      reason: `Die Geräte sind zu niedrig für eine Runde (${(core.maxY - core.minY).toFixed(0)} mm). Leg die Handys hochkant.`,
    };
  }
  if (a < minRadius) {
    return {
      ok: false,
      reason: `Die Linie ist zu kurz für eine Runde (${(core.maxX - core.minX).toFixed(0)} mm). Leg ein weiteres Gerät dazu.`,
    };
  }

  const r = Math.min(a, b, MAX_CORNER_RADIUS_MM);
  const horizontal = a - r;
  const vertical = 2 * (b - r);
  const parts: Segment[] = [
    straight(horizontal),
    arc(r, 90, 'left'),
    straight(vertical),
    arc(r, 90, 'left'),
    straight(2 * horizontal),
    arc(r, 90, 'left'),
    straight(vertical),
    arc(r, 90, 'left'),
    straight(horizontal),
  ];
  const segments = parts.filter((s) => s.length > 1e-9);
  const cx = (core.minX + core.maxX) / 2;
  const cy = (core.minY + core.maxY) / 2;
  return {
    ok: true,
    track: {
      id: `line-${tiles.length}-${a.toFixed(1)}x${b.toFixed(1)}`,
      name: 'Eine Linie',
      width,
      segments,
      origin: { x: cx, y: cy - b, heading: 0 },
    },
  };
}
