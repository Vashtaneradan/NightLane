import { lineCore, type Box, type TileRect } from '../layout/layout.ts';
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
/** Shortest lane crossing zone, in mm. */
export const CROSSING_MIN_MM = 24;
/** Half of the start area along the road: the start line and the cars on it (10 mm long), in mm. */
export const START_HALF_MM = 8;
/** Straight road before and after a lane crossing, in mm. */
export const CROSSING_MARGIN_MM = 4;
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
      /** Tiles of the devices that the reason is about. */
      tiles?: number[] | undefined;
    };

/** Smallest radius of the centerline, so that the innermost lane keeps MIN_LANE_RADIUS_MM. */
export function minCenterRadius(laneCount: number, width: number): number {
  const inner = Math.max(...laneOffsets(Math.max(1, laneCount), width).map((o) => (o < 0 ? -o : o)));
  return Math.max(MIN_LANE_RADIUS_MM + inner, width / 2 + 5);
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
export function lineTracks(tiles: readonly TileRect[], laneCount: number, eights: EightKinds = NO_EIGHTS): TrackDef[] {
  if (tiles.length === 0) return [];
  return boxTracks(lineCore(tiles), tiles, laneCount, `line-${tiles.length}`, 'Eine Linie', eights);
}

/** Which figure eights a track list gets (KONZEPT.md, section 7.5). */
export interface EightKinds {
  cross: boolean;
  bridge: boolean;
}

export const NO_EIGHTS: Readonly<EightKinds> = { cross: false, bridge: false };

/**
 * Serpentines in a box of the world, along x and turned (along y). The box must
 * be on a screen at each point. Returns all tracks that fit: first the figure
 * eights, then the serpentines, the longest first.
 */
export function boxTracks(
  core: Box,
  tiles: readonly TileRect[],
  laneCount: number,
  idPrefix: string,
  name: string,
  eights: EightKinds = NO_EIGHTS,
): TrackDef[] {
  const width = roadWidth(laneCount);
  const minRadius = minCenterRadius(laneCount, width);
  const out: TrackDef[] = [];
  const eightTracks: TrackDef[] = [];
  const along = { length: core.maxX - core.minX, across: core.maxY - core.minY };
  for (const turned of [false, true]) {
    const boxU = turned ? along.across : along.length;
    const boxV = turned ? along.length : along.across;
    const cx = (core.minX + core.maxX) / 2;
    const cy = (core.minY + core.maxY) / 2;
    // Local u, v to world. Turned by a quarter turn counterclockwise: local u goes north, local v goes west.
    const world = (u: number, v: number) => (turned ? { x: cx - v, y: cy + u } : { x: cx + u, y: cy + v });
    // The start line and the cars on it must be on one device, not on the edge of two.
    const startOk = (u: number, v: number): boolean => {
      const corners = [
        world(u - START_HALF_MM, v - width / 2),
        world(u + START_HALF_MM, v - width / 2),
        world(u - START_HALF_MM, v + width / 2),
        world(u + START_HALF_MM, v + width / 2),
      ];
      return tiles.some((t) => corners.every((c) => c.x > t.x + 1 && c.x < t.x + t.w - 1 && c.y > t.y + 1 && c.y < t.y + t.h - 1));
    };
    // Figure eights along the longer side of the box.
    if ((eights.cross || eights.bridge) && boxU >= boxV) {
      const onOneTile = (points: { u: number; v: number }[]): boolean => {
        const pts = points.map((p) => world(p.u, p.v));
        return tiles.some((t) => pts.every((c) => c.x > t.x + 1 && c.x < t.x + t.w - 1 && c.y > t.y + 1 && c.y < t.y + t.h - 1));
      };
      const shape = eight(boxU, boxV, width, minRadius, startOk, onOneTile);
      if (shape) {
        const origin = turned
          ? { x: cx - shape.start.v, y: cy + shape.start.u, heading: Math.PI / 2 }
          : { x: cx + shape.start.u, y: cy + shape.start.v, heading: 0 };
        for (const bridge of [false, true]) {
          if (bridge ? !eights.bridge : !eights.cross) continue;
          eightTracks.push({
            id: `${idPrefix}-${bridge ? 'bridge' : 'cross'}${shape.angle}-${boxU.toFixed(0)}x${boxV.toFixed(0)}`,
            name,
            width,
            segments: shape.segments,
            crossing: { ...shape.crossing, bridge },
            origin,
          });
        }
      }
    }
    for (let k = 1; k <= 8; k++) {
      // Across the line, the simple loop is only a turned copy of the loop along the line.
      if (turned && k === 1 && out.length > 0) continue;
      const shape = serpentine(boxU, boxV, k, width, minRadius, laneCount, startOk);
      if (!shape) continue;
      // Turned by a quarter turn counterclockwise: local u goes north, local v goes west.
      const origin = turned
        ? { x: cx - shape.start.v, y: cy + shape.start.u, heading: Math.PI / 2 }
        : { x: cx + shape.start.u, y: cy + shape.start.v, heading: 0 };
      out.push({
        id: `${idPrefix}-${turned ? 'c' : 'r'}${2 * k}-${boxU.toFixed(0)}x${boxV.toFixed(0)}`,
        name,
        width,
        segments: shape.segments,
        laneSwaps: shape.swaps,
        origin,
      });
    }
  }
  return [...eightTracks, ...out.sort((a, b) => length(b) - length(a))];
}

/** Turn of the two bends before and after the diagonal of a figure eight, in degrees, with cos and sin. */
const EIGHT_BENDS = [
  { degrees: 45, cos: Math.sqrt(0.5), sin: Math.sqrt(0.5) },
  { degrees: 60, cos: 0.5, sin: Math.sqrt(3) / 2 },
] as const;

/**
 * Figure eight in a local box (KONZEPT.md, section 7.5): two rows like the
 * simple loop, but the two straights cross in an X. The east loop turns left,
 * the west loop turns right, so the total turn is 0 and all lanes have the
 * same length without lane crossings.
 *
 *   top      <====U.    .U====>          U = bend of the diagonal
 *                   \  /
 *                    X      <-- crossing, on one device
 *                   /  \
 *   bottom   <====´    `====>  (start on the east part, heading east)
 *
 * The diagonals have 45° bends (crossing angle 90°). When they do not fit, 60°
 * bends (crossing angle 60°). The X moves along the rows until it is on one device.
 */
function eight(
  boxU: number,
  boxV: number,
  width: number,
  minRadius: number,
  startOk: (u: number, v: number) => boolean,
  onOneTile: (points: { u: number; v: number }[]) => boolean,
): { segments: Segment[]; crossing: { a: number; b: number; cos: number; sin: number }; start: { u: number; v: number }; angle: number } | null {
  const half = width / 2;
  const u0 = -boxU / 2 + EDGE_MARGIN_MM + half;
  const u1 = boxU / 2 - EDGE_MARGIN_MM - half;
  const v0 = -boxV / 2 + EDGE_MARGIN_MM + half;
  const v1 = boxV / 2 - EDGE_MARGIN_MM - half;
  const height = v1 - v0;
  const vm = (v0 + v1) / 2;
  if (height < 2 * minRadius) return null;
  const r = Math.min(height / 2, MAX_CORNER_RADIUS_MM);
  const rb = Math.max(minRadius, 30);
  for (const bend of EIGHT_BENDS) {
    const diagonal = (height - 2 * rb * (1 - bend.cos)) / bend.sin;
    // Crossing angle between the two diagonals, and the length of the road where they overlap.
    const crossCos = 2 * bend.sin * bend.sin - 1;
    const crossSin = 2 * bend.sin * bend.cos;
    const overlap = (2 * width) / crossSin;
    if (diagonal < overlap + 10) continue;
    // The ends of the two diagonals at a row must keep the road gap.
    if (diagonal * bend.cos < width + ROAD_GAP_MM) continue;
    const c = rb * bend.sin + (diagonal * bend.cos) / 2;
    // Area of the X: the crossing point and the road around it.
    const reach = width / crossSin / 2 + 4;
    for (let step = 0; step <= boxU / 2; step += 1) {
      for (const xc of step === 0 ? [0] : [step, -step]) {
        const east = u1 - r - (xc + c);
        const west = xc - c - (u0 + r);
        if (west < 0 || east < 2 * START_HALF_MM + 2) continue;
        const area = [-1, 1].flatMap((du) => [-1, 1].map((dv) => ({ u: xc + du * reach, v: vm + dv * reach })));
        if (!onOneTile(area)) continue;
        const first = startOffset(east, (a) => startOk(u1 - r - a, v0), 'middle');
        if (first === null) continue;
        const parts: Segment[] = [];
        const add = (seg: Segment): number => {
          parts.push(seg);
          return parts.length - 1;
        };
        add(straight(first));
        add(arc(r, 90, 'left'));
        if (height - 2 * r > 1e-9) add(straight(height - 2 * r));
        add(arc(r, 90, 'left'));
        add(straight(east));
        add(arc(rb, bend.degrees, 'left'));
        const a = add(straight(diagonal));
        add(arc(rb, bend.degrees, 'right'));
        if (west > 1e-9) add(straight(west));
        add(arc(r, 90, 'right'));
        if (height - 2 * r > 1e-9) add(straight(height - 2 * r));
        add(arc(r, 90, 'right'));
        if (west > 1e-9) add(straight(west));
        add(arc(rb, bend.degrees, 'right'));
        const b = add(straight(diagonal));
        add(arc(rb, bend.degrees, 'left'));
        add(straight(east - first));
        return {
          segments: parts,
          crossing: { a, b, cos: crossCos, sin: crossSin },
          start: { u: u1 - r - first, v: v0 },
          angle: 180 - 2 * bend.degrees,
        };
      }
    }
  }
  return null;
}

/**
 * Smallest height of the lowest device, in mm, so that a track fits on this
 * line: all lower tiles are made higher until lineTracks finds a track.
 * null when no height is enough (the line is too short).
 */
export function neededHeight(tiles: readonly TileRect[], laneCount: number): number | null {
  const grown = (h: number): TileRect[] => tiles.map((t) => (t.h >= h ? t : { ...t, y: -h / 2, h }));
  const fits = (h: number) => lineTracks(grown(h), laneCount).length > 0;
  let hi = 400;
  if (!fits(hi)) return null;
  let lo = 0;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** One track of lineTracks: the variant counts modulo the number of tracks. */
export function lineTrack(tiles: readonly TileRect[], laneCount: number, variant = 0, eights: EightKinds = NO_EIGHTS): TrackPlan {
  const all = lineTracks(tiles, laneCount, eights);
  if (all.length === 0) {
    if (tiles.length === 0) return { ok: false, reason: 'Kein Gerät in der Vorlage.' };
    const core = lineCore(tiles);
    const h = core.maxY - core.minY;
    const w = core.maxX - core.minX;
    const need = neededHeight(tiles, laneCount);
    if (need !== null && h < need) {
      let low = tiles[0] as TileRect;
      for (const t of tiles) if (t.h < low.h) low = t;
      return {
        ok: false,
        reason:
          `Für ${laneCount} Spieler braucht jedes Gerät mindestens ${Math.ceil(need)} mm Bildhöhe, ` +
          `das niedrigste hat nur ${h.toFixed(0)} mm.`,
        lowTile: low.tile,
      };
    }
    return { ok: false, reason: `Die Linie ist zu kurz für eine Runde (${w.toFixed(0)} mm). Leg ein weiteres Gerät dazu.` };
  }
  const v = ((variant % all.length) + all.length) % all.length;
  return { ok: true, track: all[v] as TrackDef, variant: v, variants: all.length };
}

export function length(track: TrackDef): number {
  let sum = 0;
  for (const s of track.segments) sum += s.length;
  return sum;
}

/**
 * Length of a lane crossing zone, in mm. The outermost lanes move by
 * width - lane width. A zone of 2.5 times that gives an X with about 30° at
 * the middle, so the crossing is clear to see.
 */
export function crossingLength(width: number, laneCount: number): number {
  const n = Math.max(1, laneCount);
  return Math.max(CROSSING_MIN_MM, 2.5 * (width - width / n));
}

export interface Part {
  seg: Segment;
  /** True when a lane crossing can go on this straight. */
  cand: boolean;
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
 * Each track gets two lane crossings on two straights, with half a turn (180°)
 * between them (KONZEPT.md, section 4.4). When no two straights are long
 * enough, smaller curves give longer straights, down to minRadius.
 *
 * Returns null when the shape does not fit.
 */
function serpentine(
  boxU: number,
  boxV: number,
  k: number,
  width: number,
  minRadius: number,
  laneCount: number,
  startOk: (u: number, v: number) => boolean,
): { segments: Segment[]; swaps: { from: number; to: number }[]; start: { u: number; v: number } } | null {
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
  let rMax = Math.min(d / 2, MAX_CORNER_RADIUS_MM);
  if (k > 1) rMax = Math.min(rMax, (u1 - u0 - width - ROAD_GAP_MM - MIN_STRAIGHT_MM) / 2);
  if (rMax < minRadius) return null;
  const zone = crossingLength(width, laneCount);

  const build = (r: number) => {
    const full = u1 - r - (u0 + r);
    if (full < (k === 1 ? 0 : MIN_STRAIGHT_MM)) return null;
    const insetCenter = u0 + width + ROAD_GAP_MM + r;
    const middle = u1 - r - insetCenter;
    const arcPart = (dir: 'left' | 'right'): Part => ({ seg: arc(r, 90, dir), cand: false });
    const line = (length: number, cand = true): Part => ({ seg: straight(length), cand });
    const uTurn = (dir: 'left' | 'right'): Part[] => [arcPart(dir), line(d - 2 * r), arcPart(dir)];
    const withStart = (first: number) => {
      // The part of row 1 after the start has no crossing, so the cars leave the start side by side.
      const parts: Part[] = [line(first, false)];
      for (let j = 1; j < rows; j++) {
        parts.push(...uTurn(j % 2 === 1 ? 'left' : 'right'));
        parts.push(line(j + 1 === rows ? full : middle));
      }
      parts.push(arcPart('left'), line(height - 2 * r), arcPart('left'), line(full - first));
      const shape = crossings(
        parts.filter((p) => p.seg.length > 1e-9),
        zone,
      );
      return shape ? { ...shape, start: { u: u1 - r - first, v: v0 } } : null;
    };
    // The start is on row 1, as near to its middle as possible, but on one device.
    // If no crossings fit then, a start near the end of row 1 leaves a longer
    // straight before the finish line for a crossing.
    const ok = (a: number) => startOk(u1 - r - a, v0);
    const middleStart = startOffset(full, ok, 'middle');
    if (middleStart === null) return null;
    const shape = withStart(middleStart);
    if (shape) return shape;
    const endStart = startOffset(full, ok, 'end');
    return endStart !== null && endStart !== middleStart ? withStart(endStart) : null;
  };

  for (let r = rMax; r > minRadius; r -= 1) {
    const shape = build(r);
    if (shape) return shape;
  }
  return build(minRadius);
}

/**
 * Length of row 1 from the start to its end, so that the start is as near to
 * the middle (or to the end) of the row as possible and ok(length) is true. The cars must be
 * on the straight at the start. Returns null when no place is ok.
 */
export function startOffset(full: number, ok: (first: number) => boolean, near: 'middle' | 'end'): number | null {
  const lo = START_HALF_MM;
  const hi = full - START_HALF_MM;
  if (hi < lo) return null;
  if (near === 'end') {
    for (let first = lo; first <= hi; first += 1) if (ok(first)) return first;
    return null;
  }
  const mid = full / 2;
  for (let step = 0; step <= full / 2; step += 1) {
    for (const first of step === 0 ? [mid] : [mid - step, mid + step]) {
      if (first >= lo && first <= hi && ok(first)) return first;
    }
  }
  return null;
}

/**
 * Put two lane crossings on two straights with half a turn between them.
 * Takes the pair with the longest shorter straight. Each crossing sits in the
 * middle of its straight.
 */
export function crossings(parts: Part[], zone: number): { segments: Segment[]; swaps: { from: number; to: number }[] } | null {
  const turn: number[] = [];
  let sum = 0;
  for (const p of parts) {
    turn.push(sum);
    sum += p.seg.length * p.seg.curvature;
  }
  const need = zone + 2 * CROSSING_MARGIN_MM;
  let best: [number, number] | null = null;
  let bestLength = 0;
  for (let a = 0; a < parts.length; a++) {
    const pa = parts[a] as Part;
    if (!pa.cand || pa.seg.length < need) continue;
    for (let b = a + 1; b < parts.length; b++) {
      const pb = parts[b] as Part;
      if (!pb.cand || pb.seg.length < need) continue;
      if (Math.abs((turn[b] as number) - (turn[a] as number) - Math.PI) > 1e-6) continue;
      const shorter = Math.min(pa.seg.length, pb.seg.length);
      if (shorter > bestLength) {
        best = [a, b];
        bestLength = shorter;
      }
    }
  }
  if (!best) return null;
  const segments: Segment[] = [];
  const swaps: { from: number; to: number }[] = [];
  parts.forEach((p, i) => {
    if (i !== best[0] && i !== best[1]) {
      segments.push(p.seg);
      return;
    }
    const rest = (p.seg.length - zone) / 2;
    segments.push(straight(rest));
    swaps.push({ from: segments.length, to: segments.length });
    segments.push(straight(zone), straight(rest));
  });
  return { segments, swaps };
}
