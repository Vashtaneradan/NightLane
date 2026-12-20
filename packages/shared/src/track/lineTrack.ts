import { lineCore, type TileRect } from '../layout/layout.ts';
import { laneOffsets } from './lane.ts';
import { arc, straight, type Segment, type TrackDef } from './track.ts';

/** Distance from the road to the outer screen edges, in mm. Keeps the road away from round corners. */
export const EDGE_MARGIN_MM = 6;
/** Smallest radius of the innermost lane, in mm. */
export const MIN_LANE_RADIUS_MM = 20;
/** Largest radius of a curve, in mm. A U-turn with more space gets a straight between two quarter curves. */
export const MAX_CORNER_RADIUS_MM = 40;
/** Smallest free space between two parts of the road that run side by side, in mm. */
export const ROAD_GAP_MM = 6;
/** Shortest lane swap zone, in mm, and its length per mm of road width. */
const SWAP_MIN_MM = 40;
const SWAP_PER_WIDTH = 3;
/** Shortest straight between two U-turns, in mm. */
const MIN_STRAIGHT_MM = 15;

/**
 * Width of the road for a number of lanes (KONZEPT.md, section 4.3):
 * 20 mm for 2 players (10 mm per lane) up to 36 mm for 6 players (6 mm per lane).
 * With few players the road is narrower, so more track fits on the screens.
 */
export function roadWidth(laneCount: number): number {
  const n = Math.max(2, Math.min(6, laneCount));
  return 12 + 4 * n;
}

export type TrackPlan =
  | { ok: true; track: TrackDef; variant: number; variants: number }
  | {
      ok: false;
      reason: string;
      /** Tile of the lowest device, when the line is too low. */
      lowTile?: number | undefined;
    };

/** Smallest radius of the centerline, so that the innermost lane keeps MIN_LANE_RADIUS_MM. */
function minCenterRadius(laneCount: number, width: number): number {
  const inner = Math.max(...laneOffsets(Math.max(1, laneCount), width).map((o) => (o < 0 ? -o : o)));
  return Math.max(MIN_LANE_RADIUS_MM + inner, width / 2 + 5);
}

/**
 * Smallest height of the line (the lowest device) for the simple loop, in mm.
 * The loop has two rows of road that a U-turn with the smallest radius connects.
 */
export function minLineHeight(laneCount: number): number {
  const width = roadWidth(laneCount);
  return Math.max(2 * minCenterRadius(laneCount, width), width + ROAD_GAP_MM) + width + 2 * EDGE_MARGIN_MM;
}

/**
 * Tracks for the template "Eine Linie" (KONZEPT.md, section 7.2).
 *
 * Each track is a serpentine: rows of road connected by U-turns, and a
 * return straight along one edge. With 2 rows it is a long loop with round
 * corners. More rows fit on high or many devices and give a longer track with
 * more curves. The rows can run along the line (west to east) or across it
 * (south to north). All tracks stay inside the part of the line that is on a
 * screen at each point, with a margin to the outer edges.
 *
 * Returns all tracks that fit, the longest first.
 */
export function lineTracks(tiles: readonly TileRect[], laneCount: number): TrackDef[] {
  if (tiles.length === 0) return [];
  const core = lineCore(tiles);
  const width = roadWidth(laneCount);
  const minRadius = minCenterRadius(laneCount, width);
  const out: TrackDef[] = [];
  const along = { length: core.maxX - core.minX, across: core.maxY - core.minY };
  for (const turned of [false, true]) {
    const boxU = turned ? along.across : along.length;
    const boxV = turned ? along.length : along.across;
    for (let k = 1; k <= 8; k++) {
      // Across the line, the simple loop is only a turned copy of the loop along the line.
      if (turned && k === 1 && out.length > 0) continue;
      const shape = serpentine(boxU, boxV, k, width, minRadius);
      if (!shape) continue;
      const cx = (core.minX + core.maxX) / 2;
      const cy = (core.minY + core.maxY) / 2;
      // Turned by a quarter turn counterclockwise: local u goes north, local v goes west.
      const origin = turned
        ? { x: cx - shape.start.v, y: cy + shape.start.u, heading: Math.PI / 2 }
        : { x: cx + shape.start.u, y: cy + shape.start.v, heading: 0 };
      out.push({
        id: `line-${tiles.length}-${turned ? 'c' : 'r'}${2 * k}-${boxU.toFixed(0)}x${boxV.toFixed(0)}`,
        name: 'Eine Linie',
        width,
        segments: shape.segments,
        laneSwap: shape.swap,
        origin,
      });
    }
  }
  return out.sort((a, b) => length(b) - length(a));
}

/** One track of lineTracks: the variant counts modulo the number of tracks. */
export function lineTrack(tiles: readonly TileRect[], laneCount: number, variant = 0): TrackPlan {
  const all = lineTracks(tiles, laneCount);
  if (all.length === 0) {
    if (tiles.length === 0) return { ok: false, reason: 'Kein Gerät in der Vorlage.' };
    const core = lineCore(tiles);
    const h = core.maxY - core.minY;
    const w = core.maxX - core.minX;
    const need = minLineHeight(laneCount);
    if (h < need) {
      let low = tiles[0] as TileRect;
      for (const t of tiles) if (t.h < low.h) low = t;
      return {
        ok: false,
        reason:
          `Für ${laneCount} Spieler braucht jedes Gerät mindestens ${need.toFixed(0)} mm Bildhöhe, ` +
          `das niedrigste hat nur ${h.toFixed(0)} mm.`,
        lowTile: low.tile,
      };
    }
    return { ok: false, reason: `Die Linie ist zu kurz für eine Runde (${w.toFixed(0)} mm). Leg ein weiteres Gerät dazu.` };
  }
  const v = ((variant % all.length) + all.length) % all.length;
  return { ok: true, track: all[v] as TrackDef, variant: v, variants: all.length };
}

function length(track: TrackDef): number {
  let sum = 0;
  for (const s of track.segments) sum += s.length;
  return sum;
}

/**
 * Serpentine with 2k rows in a local box of size boxU × boxV, centered on 0.
 * Rows run along u. The start is in the middle of the lowest row, heading +u.
 *
 *   row 2k   <=================.
 *   ...      (U-turns: left at the +u end, right near the -u end)
 *   row 2    <======== U        |
 *   row 1    ========> U        |
 *   return  .------------------´   (along the -u edge, from row 2k down to row 1)
 *
 * Returns null when the shape does not fit.
 */
function serpentine(
  boxU: number,
  boxV: number,
  k: number,
  width: number,
  minRadius: number,
): { segments: Segment[]; swap: { from: number; to: number }; start: { u: number; v: number } } | null {
  const half = width / 2;
  const u0 = -boxU / 2 + EDGE_MARGIN_MM + half;
  const u1 = boxU / 2 - EDGE_MARGIN_MM - half;
  const v0 = -boxV / 2 + EDGE_MARGIN_MM + half;
  const v1 = boxV / 2 - EDGE_MARGIN_MM - half;
  const height = v1 - v0;
  const rows = 2 * k;
  const d = height / (rows - 1);
  if (d < width + ROAD_GAP_MM) return null;
  // The right U-turns near the -u end leave space for the return straight.
  // With more than 2 rows, a smaller radius can make space for the rows in the middle.
  let r = Math.min(d / 2, MAX_CORNER_RADIUS_MM);
  if (k > 1) r = Math.min(r, (u1 - u0 - width - ROAD_GAP_MM - MIN_STRAIGHT_MM) / 2);
  if (r < minRadius) return null;

  const full = u1 - r - (u0 + r);
  if (full < (k === 1 ? 0 : MIN_STRAIGHT_MM)) return null;
  const insetCenter = u0 + width + ROAD_GAP_MM + r;
  const middle = u1 - r - insetCenter;

  const uTurn = (dir: 'left' | 'right'): Segment[] => [arc(r, 90, dir), straight(d - 2 * r), arc(r, 90, dir)];
  const parts: Segment[] = [straight(full / 2)];
  for (let j = 1; j + 1 < rows; j++) {
    const atEnd = j % 2 === 1;
    parts.push(...uTurn(atEnd ? 'left' : 'right'));
    parts.push(straight(middle));
  }
  // The last row is where the track has made half of its turn (180°). The lane
  // swap sits in its middle, so all lanes have the same length (KONZEPT.md, section 4.4).
  // A short row also uses the two curves at its ends for the swap.
  const zoneLength = Math.max(SWAP_MIN_MM, SWAP_PER_WIDTH * width);
  const before: Segment[] = [arc(r, 90, 'left'), straight(d - 2 * r)];
  const after: Segment[] = [straight(height - 2 * r), arc(r, 90, 'left'), straight(full / 2)];
  let zone: Segment[];
  if (full >= zoneLength) {
    before.push(arc(r, 90, 'left'), straight((full - zoneLength) / 2));
    zone = [straight(zoneLength)];
    after.unshift(straight((full - zoneLength) / 2), arc(r, 90, 'left'));
  } else {
    zone = [arc(r, 90, 'left'), straight(full), arc(r, 90, 'left')];
  }
  const keep = (list: Segment[]) => list.filter((seg) => seg.length > 1e-9);
  const head = keep([...parts, ...before]);
  const mid = keep(zone);
  const tail = keep(after);
  return {
    segments: [...head, ...mid, ...tail],
    swap: { from: head.length, to: head.length + mid.length - 1 },
    start: { u: (u0 + u1) / 2, v: v0 },
  };
}
