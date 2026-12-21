import { cellsOf, seamsOf, type Box, type Seam, type Template, type TileRect } from '../layout/layout.ts';
import {
  boxTracks,
  lineTrack,
  lineTracks,
  crossingLength,
  crossings,
  EDGE_MARGIN_MM,
  length,
  MAX_CORNER_RADIUS_MM,
  minCenterRadius,
  NO_EIGHTS,
  type EightKinds,
  ROAD_GAP_MM,
  roadWidth,
  START_HALF_MM,
  type Part,
  type TrackPlan,
} from './lineTrack.ts';
import { DEFAULT_ELEMENTS, withElements, type TrackElements } from './elements.ts';
import { trackDifficulty, type Difficulty } from './difficulty.ts';
import { circuitTracks } from './circuitTrack.ts';
import { layoutKey } from './course.ts';
import { loopSearch, loopTrackProblem } from './loopTrack.ts';
import { arc, straight, type TrackDef } from './track.ts';
import { isPinwheel } from './pinwheel.ts';
import { mostTracks, pickVaried, trackValue } from './variety.ts';

/**
 * Shortest common edge of two tiles that a road can cross, in mm
 * (KONZEPT.md, section 7.1: road width plus a margin).
 */
export const MIN_LINK_MM = 50;

/** Shortest part of the road on each device, in mm. */
const VISIT_MM = 40;

/** A start area this far from the device edges is good enough, in mm. */
const MARGIN_GOOD_MM = 25;

/** Largest number of tracks that the host can switch through. */
const MAX_VARIANTS = 12;

/** Unit vectors of the four directions: 0 = east, 1 = north, 2 = west, 3 = south. */
const DIR = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
] as const;

/**
 * Tracks for a free layout of the devices (KONZEPT.md, section 7.1). They also
 * work for the templates "Eine Linie" and "Zwei Linien".
 *
 * 1. Serpentines and figure eights in the largest boxes that are on a screen
 *    (or in a gap between two devices) at each point, when each device has a
 *    good part of the box.
 * 2. Outlines: the devices are the nodes of a graph, two devices that touch
 *    along at least MIN_LINK_MM are neighbors. For each connected set of
 *    links, each device gets a box. The box goes to the edge of a linked
 *    neighbor and keeps a margin to all other edges. The outline of all
 *    boxes, with round corners, is the track. It is closed and goes over each
 *    device. Different link sets give different shapes, for example a C or
 *    a U.
 *
 * Returns all tracks that fit: the figure eights first, then the longest.
 */
export function freeTracks(tiles: readonly TileRect[], laneCount: number, eights: EightKinds = NO_EIGHTS): TrackDef[] {
  if (tiles.length === 0) return [];
  const width = roadWidth(laneCount);
  const minRadius = minCenterRadius(laneCount, width);
  const out: TrackDef[] = [];
  const seen = new Set<string>();
  const add = (track: TrackDef): void => {
    // Tracks with the same curves and nearly the same length look the same.
    const turns = track.segments.map((s) => (s.curvature > 0 ? 'L' : s.curvature < 0 ? 'R' : '')).join('');
    const kind = track.crossing ? (track.crossing.bridge ? 'B' : 'X') : '';
    const key = `${kind}${turns}-${Math.round(length(track) / 50)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(track);
  };

  // Screens with the gaps between neighbors: the road may cross a gap.
  const seams = seamsOf(tiles);
  const cells = cellsOf(tiles, seams);
  coveredBoxes(cells).forEach((box, i) => {
    for (const track of boxTracks(box, tiles, laneCount, `free-${tiles.length}-b${i}`, FREE_NAME, eights)) add(track);
  });

  const links = seams.filter((s) => seamLength(s) >= MIN_LINK_MM);
  for (let mask = 1; mask < 1 << links.length; mask++) {
    const chosen = links.filter((_, i) => (mask & (1 << i)) !== 0);
    if (!connects(tiles, chosen)) continue;
    for (let r = MAX_CORNER_RADIUS_MM; r >= minRadius; r -= 1) {
      const raw = outline(tiles, seams, chosen, width / 2 + EDGE_MARGIN_MM, r);
      const polygon = raw && removeSteps(raw, 2 * r);
      if (!polygon) continue;
      const track = outlineTrack(polygon, r, tiles, cells, width, laneCount);
      if (track) {
        add({ ...track, id: `free-${tiles.length}-o${mask}-r${r}` });
        break;
      }
    }
  }
  // Figure eights first, then the longest.
  return out.sort((a, b) => (b.crossing ? 1 : 0) - (a.crossing ? 1 : 0) || length(b) - length(a)).slice(0, MAX_VARIANTS);
}

/** Name of the tracks on a free layout. */
const FREE_NAME = 'Freie Anordnung';

/**
 * Last results of trackChoices. The lobby asks again after each change, often
 * for the same layout, and one search takes up to a few hundred ms.
 */
const cache = new Map<string, TrackDef[]>();
const CACHE_SIZE = 24;

/**
 * All tracks for a template on a layout, in the order of "Andere Strecke"
 * (KONZEPT.md, section 7.7). They come from three generators: the fixed shapes
 * (lineTracks or freeTracks), the loops with right angles (loopTrack.ts) and
 * the free circuits (circuitTrack.ts). The list has only tracks that look
 * different (variety.ts), and none with the shape of a pinwheel (pinwheel.ts).
 * The first is a figure eight when one fits and is switched on, on the line
 * the first fixed shape.
 */
export function trackChoices(template: Template, tiles: readonly TileRect[], laneCount: number, eights: EightKinds = NO_EIGHTS): TrackDef[] {
  if (tiles.length === 0) return [];
  const key = `${template}|${eights.cross ? 1 : 0}${eights.bridge ? 1 : 0}|${layoutKey(tiles, laneCount)}`;
  const known = cache.get(key);
  if (known) return [...known];
  const line = template === 'line';
  const name = line ? 'Eine Linie' : FREE_NAME;
  const fixed = line ? lineTracks(tiles, laneCount, eights) : freeTracks(tiles, laneCount, eights);
  const loops = loopSearch(tiles, laneCount, eights, name);
  const found = [...fixed, ...loops.tracks, ...circuitTracks(tiles, laneCount, eights, name, loops.corners, [...fixed, ...loops.tracks])];
  const all = found.filter((t) => !isPinwheel(t));
  const best = [...all].sort((a, b) => (b.crossing ? 1 : 0) - (a.crossing ? 1 : 0) || trackValue(b) - trackValue(a))[0];
  const tracks = pickVaried(all, line && fixed[0] && all.includes(fixed[0]) ? fixed[0] : best, mostTracks(tiles.length));
  cache.set(key, tracks);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
  return [...tracks];
}

/** Why no track fits on a free layout, for the lobby. */
function noFreeTrack(tiles: readonly TileRect[], laneCount: number): TrackPlan {
  const problem = loopTrackProblem(tiles, laneCount);
  if (problem?.kind === 'small') {
    return { ok: false, reason: `Für ${laneCount} Spieler ist ein Gerät zu klein, auch mit verkleinerter Strecke.`, tiles: [problem.tile] };
  }
  if (problem?.kind === 'edge') {
    const reason = problem.touch
      ? `Die Strecke muss über die Kanten hin und zurück, aber die Geräte berühren sich zu wenig (längste Kante ${problem.touch.mm.toFixed(0)} mm). Leg sie mit mehr Kante aneinander.`
      : 'Die Geräte berühren sich nicht. Leg sie Kante an Kante.';
    return { ok: false, reason, tiles: problem.tiles };
  }
  return {
    ok: false,
    reason: `Für ${laneCount} Spieler passt auf diese Anordnung keine Strecke. Leg die Geräte anders hin, zum Beispiel mit mehr Kante aneinander.`,
  };
}

/**
 * One track of trackChoices: the variant counts modulo the number of tracks.
 * Without a track: the reason for the lobby.
 */
export function chooseTrack(template: Template, tiles: readonly TileRect[], laneCount: number, variant = 0, eights: EightKinds = NO_EIGHTS): TrackPlan {
  if (tiles.length === 0) return { ok: false, reason: 'Kein Gerät in der Vorlage.' };
  const all = trackChoices(template, tiles, laneCount, eights);
  if (all.length === 0) return template === 'line' ? lineTrack(tiles, laneCount, 0, eights) : noFreeTrack(tiles, laneCount);
  const v = ((variant % all.length) + all.length) % all.length;
  return { ok: true, track: all[v] as TrackDef, variant: v, variants: all.length };
}

/** One track of freeTracks: the variant counts modulo the number of tracks. */
export function freeTrack(tiles: readonly TileRect[], laneCount: number, variant = 0, eights: EightKinds = NO_EIGHTS): TrackPlan {
  const all = freeTracks(tiles, laneCount, eights);
  if (all.length === 0) {
    if (tiles.length === 0) return { ok: false, reason: 'Kein Gerät in der Vorlage.' };
    return {
      ok: false,
      reason: `Für ${laneCount} Spieler passt auf diese Anordnung keine Strecke. Leg die Geräte anders hin oder nimm größere Geräte.`,
    };
  }
  const v = ((variant % all.length) + all.length) % all.length;
  return { ok: true, track: all[v] as TrackDef, variant: v, variants: all.length };
}

/** Order of the tracks in the lobby. */
const DIFFICULTY_ORDER: Readonly<Record<Difficulty, number>> = { easy: 0, medium: 1, hard: 2 };

/**
 * The tracks that the host goes through in the lobby: all tracks of
 * trackChoices with the switched-on track elements, first the easy ones, then
 * the medium ones, then the hard ones (KONZEPT.md, section 7.8). Tracks with
 * the same difficulty keep the order of trackChoices.
 */
export function lobbyTracks(template: Template, tiles: readonly TileRect[], laneCount: number, elements: TrackElements = DEFAULT_ELEMENTS): TrackDef[] {
  return trackChoices(template, tiles, laneCount, { cross: elements.cross, bridge: elements.bridge })
    .map((t) => withElements(t, elements))
    .map((track) => ({ track, order: DIFFICULTY_ORDER[trackDifficulty(track)] }))
    .sort((a, b) => a.order - b.order)
    .map((c) => c.track);
}

/**
 * Track for a template: the variant counts modulo the number of tracks that
 * fit (lobbyTracks). The switched-on track elements are on it.
 */
export function planTrack(
  template: Template,
  tiles: readonly TileRect[],
  laneCount: number,
  variant = 0,
  elements: TrackElements = DEFAULT_ELEMENTS,
): TrackPlan {
  const all = lobbyTracks(template, tiles, laneCount, elements);
  // Without a track, chooseTrack has the reason.
  if (all.length === 0) return chooseTrack(template, tiles, laneCount, 0, { cross: elements.cross, bridge: elements.bridge });
  const v = ((variant % all.length) + all.length) % all.length;
  return { ok: true, track: all[v] as TrackDef, variant: v, variants: all.length };
}

/** Largest number of boxes that get serpentines. */
const MAX_BOXES = 3;

/**
 * The largest boxes that are in the cells at each point, where each cell has
 * at least MIN_LINK_MM of the box in both directions. The largest area first,
 * without boxes that are in a larger box.
 */
export function coveredBoxes(cells: readonly TileRect[]): Box[] {
  if (cells.length === 0) return [];
  const xs = gridLines(cells.flatMap((t) => [t.x, t.x + t.w]));
  const ys = gridLines(cells.flatMap((t) => [t.y, t.y + t.h]));
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  // sum[i][j]: number of filled grid cells left of i and below j.
  const sum: number[][] = Array.from({ length: nx + 1 }, () => new Array<number>(ny + 1).fill(0));
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const cx = ((xs[i] as number) + (xs[i + 1] as number)) / 2;
      const cy = ((ys[j] as number) + (ys[j + 1] as number)) / 2;
      const filled = cells.some((t) => cx > t.x - 1e-3 && cx < t.x + t.w + 1e-3 && cy > t.y - 1e-3 && cy < t.y + t.h + 1e-3) ? 1 : 0;
      (sum[i + 1] as number[])[j + 1] = filled + (sum[i] as number[])[j + 1]! + (sum[i + 1] as number[])[j]! - (sum[i] as number[])[j]!;
    }
  }
  const at = (i: number, j: number): number => (sum[i] as number[])[j] as number;
  const found: Box[] = [];
  for (let i0 = 0; i0 < nx; i0++) {
    for (let i1 = i0 + 1; i1 <= nx; i1++) {
      for (let j0 = 0; j0 < ny; j0++) {
        for (let j1 = j0 + 1; j1 <= ny; j1++) {
          if (at(i1, j1) - at(i0, j1) - at(i1, j0) + at(i0, j0) !== (i1 - i0) * (j1 - j0)) break;
          const box = { minX: xs[i0] as number, maxX: xs[i1] as number, minY: ys[j0] as number, maxY: ys[j1] as number };
          if (cells.every((t) => overlap(t.x, t.x + t.w, box.minX, box.maxX) >= MIN_LINK_MM && overlap(t.y, t.y + t.h, box.minY, box.maxY) >= MIN_LINK_MM)) {
            found.push(box);
          }
        }
      }
    }
  }
  const area = (b: Box) => (b.maxX - b.minX) * (b.maxY - b.minY);
  found.sort((a, b) => area(b) - area(a));
  const out: Box[] = [];
  for (const b of found) {
    if (out.some((o) => b.minX >= o.minX && b.maxX <= o.maxX && b.minY >= o.minY && b.maxY <= o.maxY)) continue;
    out.push(b);
    if (out.length === MAX_BOXES) break;
  }
  return out;
}

/** Sorted values, where values nearer than 1e-3 mm to the one before are left out. */
function gridLines(values: readonly number[]): number[] {
  const out: number[] = [];
  for (const v of [...values].sort((a, b) => a - b)) if (out.length === 0 || v - (out[out.length - 1] as number) > 1e-3) out.push(v);
  return out;
}

function overlap(a0: number, a1: number, b0: number, b1: number): number {
  return Math.min(a1, b1) - Math.max(a0, b0);
}

function seamLength(s: Seam): number {
  return Math.abs(s.x2 - s.x1) + Math.abs(s.y2 - s.y1);
}

/** True when the links connect all tiles. */
function connects(tiles: readonly TileRect[], links: readonly Seam[]): boolean {
  const reached = new Set<number>([(tiles[0] as TileRect).tile]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const l of links) {
      if (reached.has(l.a) !== reached.has(l.b)) {
        reached.add(l.a);
        reached.add(l.b);
        grew = true;
      }
    }
  }
  return tiles.every((t) => reached.has(t.tile));
}

interface Point {
  x: number;
  y: number;
}

/**
 * Outline of the device boxes, counterclockwise, as corner points. Each edge
 * runs east, north, west or south. null when the boxes do not give one simple
 * outline (an empty box, a hole, or two boxes that touch only at a corner).
 *
 * A box keeps margin to a free screen edge, and r to an edge that touches a
 * device without a link, so the road can turn there. At a link the box goes
 * over the gap to the edge of the device, where the box of the neighbor starts.
 */
function outline(tiles: readonly TileRect[], seams: readonly Seam[], links: readonly Seam[], margin: number, r: number): Point[] | null {
  const boxes: Box[] = [];
  for (const t of tiles) {
    // Inset of the four sides: east, north, west, south.
    const inset = [margin, margin, margin, margin];
    for (const s of seams) {
      if (s.a !== t.tile && s.b !== t.tile) continue;
      const side = s.a === t.tile ? toSide(s.dir) : toSide((s.dir + 2) % 4);
      const linked = links.includes(s);
      inset[side] = linked ? 0 : Math.max(inset[side] as number, margin, r);
    }
    // A linked side goes over the gap to the edge of the device, also when another seam on that side has no link.
    const frame = [t.frameX ?? 0, t.frameY ?? 0, t.frameX ?? 0, t.frameY ?? 0];
    for (const s of links) {
      if (s.a === t.tile) inset[toSide(s.dir)] = -(frame[toSide(s.dir)] as number);
      if (s.b === t.tile) inset[toSide((s.dir + 2) % 4)] = -(frame[toSide((s.dir + 2) % 4)] as number);
    }
    const box = {
      minX: t.x + (inset[2] as number),
      maxX: t.x + t.w - (inset[0] as number),
      minY: t.y + (inset[3] as number),
      maxY: t.y + t.h - (inset[1] as number),
    };
    if (box.maxX - box.minX < 1 || box.maxY - box.minY < 1) return null;
    boxes.push(box);
  }
  return unionOutline(boxes);
}

/** Seam direction (0 = north, 1 = east, 2 = south, 3 = west) to side index (0 = east, 1 = north, 2 = west, 3 = south). */
function toSide(dir: number): number {
  return [1, 0, 3, 2][dir] as number;
}

/** Outline of a union of boxes, counterclockwise, or null when it is not one simple polygon. */
function unionOutline(input: readonly Box[]): Point[] | null {
  // Values nearer than 1e-3 mm are one grid line: in a free layout, two boxes that touch can differ by a rounding error.
  const xs = gridLines(input.flatMap((b) => [b.minX, b.maxX]));
  const ys = gridLines(input.flatMap((b) => [b.minY, b.maxY]));
  const snap = (lines: number[], v: number): number => lines.reduce((best, l) => (Math.abs(l - v) < Math.abs(best - v) ? l : best));
  const boxes = input.map((b) => ({ minX: snap(xs, b.minX), maxX: snap(xs, b.maxX), minY: snap(ys, b.minY), maxY: snap(ys, b.maxY) }));
  const filled = (i: number, j: number): boolean => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false;
    const cx = ((xs[i] as number) + (xs[i + 1] as number)) / 2;
    const cy = ((ys[j] as number) + (ys[j + 1] as number)) / 2;
    return boxes.some((b) => cx > b.minX && cx < b.maxX && cy > b.minY && cy < b.maxY);
  };
  // Directed edges with the inside on the left, between grid points (i, j).
  const next = new Map<string, [number, number][]>();
  let count = 0;
  const addEdge = (i0: number, j0: number, i1: number, j1: number): void => {
    const key = `${i0},${j0}`;
    const list = next.get(key) ?? [];
    list.push([i1, j1]);
    next.set(key, list);
    count++;
  };
  let first: [number, number] | null = null;
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      if (!filled(i, j)) continue;
      if (!filled(i, j - 1)) {
        addEdge(i, j, i + 1, j);
        first ??= [i, j];
      }
      if (!filled(i + 1, j)) addEdge(i + 1, j, i + 1, j + 1);
      if (!filled(i, j + 1)) addEdge(i + 1, j + 1, i, j + 1);
      if (!filled(i - 1, j)) addEdge(i, j + 1, i, j);
    }
  }
  if (!first) return null;
  for (const list of next.values()) if (list.length !== 1) return null;
  const points: Point[] = [];
  let [i, j] = first;
  let prevDir = -1;
  for (let k = 0; k < count; k++) {
    const to = (next.get(`${i},${j}`) as [number, number][])[0] as [number, number];
    const dir = to[0] > i ? 0 : to[1] > j ? 1 : to[0] < i ? 2 : 3;
    if (dir !== prevDir) points.push({ x: xs[i] as number, y: ys[j] as number });
    prevDir = dir;
    [i, j] = to;
    if (i === first[0] && j === first[1] && k + 1 < count) return null;
  }
  if (i !== first[0] || j !== first[1]) return null;
  // The first point can be in the middle of an edge.
  const p0 = points[0] as Point;
  const pn = points[points.length - 1] as Point;
  const p1 = points[1] as Point;
  if ((pn.y === p0.y && p0.y === p1.y) || (pn.x === p0.x && p0.x === p1.x)) points.shift();
  return points;
}

/**
 * Remove small steps from a polygon. A step is an edge shorter than minLength
 * between two edges in the same direction. Of the two parallel edges, the
 * outer one moves onto the line of the inner one, so the shape only gets
 * smaller and stays on the screens. null when the polygon falls apart.
 */
function removeSteps(input: readonly Point[], minLength: number): Point[] | null {
  let pts = input.map((p) => ({ ...p }));
  for (let guard = 0; guard < 64; guard++) {
    const n = pts.length;
    if (n < 4) return null;
    let changed = false;
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i + n - 1) % n] as Point;
      const p1 = pts[i] as Point;
      const p2 = pts[(i + 1) % n] as Point;
      const p3 = pts[(i + 2) % n] as Point;
      const len = Math.abs(p2.x - p1.x) + Math.abs(p2.y - p1.y);
      if (len >= minLength || len === 0) continue;
      const d = direction(p0, p1);
      if (direction(p2, p3) !== d) continue;
      // Left normal of the direction d points to the inside.
      const nx = -(DIR[d] as Point).y;
      const ny = (DIR[d] as Point).x;
      const firstInside = p1.x * nx + p1.y * ny > p2.x * nx + p2.y * ny;
      if (firstInside) {
        // The edge after the step moves onto the line of the edge before it.
        if (nx !== 0) p3.x = p1.x;
        else p3.y = p1.y;
      } else {
        // The edge before the step moves onto the line of the edge after it.
        if (nx !== 0) p0.x = p2.x;
        else p0.y = p2.y;
      }
      pts.splice(Math.max(i, (i + 1) % n), 1);
      pts.splice(Math.min(i, (i + 1) % n), 1);
      changed = true;
      break;
    }
    pts = withoutStraightPoints(pts);
    if (!changed) return pts;
  }
  return null;
}

/** Remove points in the middle of a straight edge and double points. */
function withoutStraightPoints(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[(i + pts.length - 1) % pts.length] as Point;
    const b = pts[i] as Point;
    const c = pts[(i + 1) % pts.length] as Point;
    if (b.x === c.x && b.y === c.y) continue;
    if ((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y)) continue;
    out.push(b);
  }
  return out;
}

/** Direction of the edge from a to b: 0 = east, 1 = north, 2 = west, 3 = south. */
function direction(a: Point, b: Point): number {
  if (b.x > a.x) return 0;
  if (b.y > a.y) return 1;
  if (b.x < a.x) return 2;
  return 3;
}

/**
 * Track along a polygon with round corners of radius r. The start is on the
 * longest straight where the start area fits on one device. null when an
 * edge is too short for its corners, when two parts of the road come too near,
 * or when no lane crossings fit.
 */
function outlineTrack(
  polygon: readonly Point[],
  r: number,
  tiles: readonly TileRect[],
  cells: readonly TileRect[],
  width: number,
  laneCount: number,
): TrackDef | null {
  const n = polygon.length;
  if (n < 4) return null;
  const edges = polygon.map((a, i) => {
    const b = polygon[(i + 1) % n] as Point;
    return { a, dir: direction(a, b), length: Math.abs(b.x - a.x) + Math.abs(b.y - a.y) };
  });
  // Each edge has a quarter curve at both ends.
  if (edges.some((e) => e.length - 2 * r < -1e-9)) return null;
  const clear = width + ROAD_GAP_MM;
  // Two edges that are not neighbors must keep the road gap.
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (edgeDistance(edges[i] as Edge, edges[j] as Edge) < clear - 1e-9) return null;
    }
  }
  const zone = crossingLength(width, laneCount);
  // Distance of the start area (start line and the cars on it) to the edges of its device. -1 when it is not on one device.
  const startMargin = (p: Point, dir: number): number => {
    const d = DIR[dir] as Point;
    const nx = -d.y;
    const ny = d.x;
    const corners = [-1, 1].flatMap((along) =>
      [-1, 1].map((across) => ({
        x: p.x + along * START_HALF_MM * d.x + (across * width * nx) / 2,
        y: p.y + along * START_HALF_MM * d.y + (across * width * ny) / 2,
      })),
    );
    let best = -1;
    for (const t of tiles) {
      let m = Infinity;
      for (const c of corners) m = Math.min(m, c.x - t.x, t.x + t.w - c.x, c.y - t.y, t.y + t.h - c.y);
      if (m > best) best = m;
    }
    return best;
  };
  // Start places: far from the device edges first (up to MARGIN_GOOD_MM), then near the middle of a long straight.
  const candidates: { i: number; first: number; score: number }[] = [];
  edges.forEach((e, i) => {
    const full = e.length - 2 * r;
    const d = DIR[e.dir] as Point;
    for (let first = START_HALF_MM; first <= full - START_HALF_MM; first += 2) {
      const a = e.length - r - first;
      const m = startMargin({ x: e.a.x + d.x * a, y: e.a.y + d.y * a }, e.dir);
      if (m < 1) continue;
      candidates.push({ i, first, score: Math.min(m, MARGIN_GOOD_MM) * 1000 + full - Math.abs(first - full / 2) });
    }
  });
  candidates.sort((p, q) => q.score - p.score);
  const tried = new Set<string>();
  for (const c of candidates) {
    const key = `${c.i}:${Math.round(c.first / 20)}`;
    if (tried.has(key)) continue;
    tried.add(key);
    if (tried.size > 12) break;
    const { i, first } = c;
    const e = edges[i] as Edge;
    const full = e.length - 2 * r;
    const d = DIR[e.dir] as Point;
    const parts: Part[] = [{ seg: straight(first), cand: false }];
    for (let k = 1; k <= n; k++) {
      const prev = edges[(i + k - 1) % n] as Edge;
      const cur = edges[(i + k) % n] as Edge;
      parts.push({ seg: arc(r, 90, (cur.dir - prev.dir + 4) % 4 === 1 ? 'left' : 'right'), cand: false });
      parts.push({ seg: straight(k === n ? full - first : cur.length - 2 * r), cand: true });
    }
    const shape = crossings(
      parts.filter((p) => p.seg.length > 1e-9),
      zone,
    );
    if (!shape) continue;
    const a = e.length - r - first;
    const track: TrackDef = {
      id: 'free',
      name: FREE_NAME,
      width,
      segments: shape.segments,
      laneSwaps: shape.swaps,
      origin: { x: e.a.x + d.x * a, y: e.a.y + d.y * a, heading: (e.dir * Math.PI) / 2 },
    };
    return roadClear(track, e.dir, clear, tiles, cells) ? track : null;
  }
  return null;
}

interface Edge {
  a: Point;
  dir: number;
  length: number;
}

/** Shortest distance between two axis-parallel edges. */
function edgeDistance(p: Edge, q: Edge): number {
  const box = (e: Edge) => {
    const d = DIR[e.dir] as Point;
    const bx = e.a.x + d.x * e.length;
    const by = e.a.y + d.y * e.length;
    return { minX: Math.min(e.a.x, bx), maxX: Math.max(e.a.x, bx), minY: Math.min(e.a.y, by), maxY: Math.max(e.a.y, by) };
  };
  const a = box(p);
  const b = box(q);
  const dx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX);
  const dy = Math.max(0, a.minY - b.maxY, b.minY - a.maxY);
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Check the centerline with points about every 4 mm: two points that are far
 * apart along the road must keep the road gap, and the road must be on a
 * screen or in a gap between two devices (cells). Only for tracks with
 * straights and quarter curves along the axes.
 */
function roadClear(track: TrackDef, startDir: number, clear: number, tiles: readonly TileRect[], cells: readonly TileRect[]): boolean {
  const points: { x: number; y: number; s: number }[] = [];
  let x = track.origin?.x ?? 0;
  let y = track.origin?.y ?? 0;
  let dir = startDir;
  let s = 0;
  for (const seg of track.segments) {
    const d = DIR[dir] as Point;
    const steps = Math.max(1, Math.ceil(seg.length / 4));
    if (seg.curvature === 0) {
      for (let k = 0; k < steps; k++) points.push({ x: x + (d.x * seg.length * k) / steps, y: y + (d.y * seg.length * k) / steps, s: s + (seg.length * k) / steps });
      x += d.x * seg.length;
      y += d.y * seg.length;
    } else {
      const left = seg.curvature > 0;
      const radius = 1 / Math.abs(seg.curvature);
      const nx = left ? -d.y : d.y;
      const ny = left ? d.x : -d.x;
      // Points on the quarter circle without trigonometry: u = tan(angle / 2) from 0 to 1.
      for (let k = 0; k < steps; k++) {
        const u = k / steps;
        const c = (1 - u * u) / (1 + u * u);
        const sn = (2 * u) / (1 + u * u);
        points.push({ x: x + radius * (sn * d.x + (1 - c) * nx), y: y + radius * (sn * d.y + (1 - c) * ny), s: s + seg.length * u });
      }
      x += radius * (d.x + nx);
      y += radius * (d.y + ny);
      dir = (dir + (left ? 1 : 3)) % 4;
    }
    s += seg.length;
  }
  const total = s;
  // The road and a small margin are on a screen: the point and four points at half the road width plus 2 mm.
  const reach = track.width / 2 + 2;
  const onScreen = (px: number, py: number) => cells.some((t) => px >= t.x - 1e-6 && px <= t.x + t.w + 1e-6 && py >= t.y - 1e-6 && py <= t.y + t.h + 1e-6);
  for (const p of points) {
    if (!onScreen(p.x, p.y) || !onScreen(p.x + reach, p.y) || !onScreen(p.x - reach, p.y) || !onScreen(p.x, p.y + reach) || !onScreen(p.x, p.y - reach)) {
      return false;
    }
  }
  // The track goes over each device: at least VISIT_MM of road on each screen.
  for (const t of tiles) {
    const inside = points.filter((p) => p.x > t.x && p.x < t.x + t.w && p.y > t.y && p.y < t.y + t.h).length;
    if (inside * 4 < VISIT_MM) return false;
  }
  // Along the road, points nearer than this are neighbors on the same curve.
  const near = 1.7 * clear;
  for (let i = 0; i < points.length; i++) {
    const p = points[i] as { x: number; y: number; s: number };
    for (let j = i + 1; j < points.length; j++) {
      const q = points[j] as { x: number; y: number; s: number };
      const along = Math.min(q.s - p.s, total - (q.s - p.s));
      if (along < near) continue;
      const dx = p.x - q.x;
      const dy = p.y - q.y;
      if (dx * dx + dy * dy < (clear - 0.5) * (clear - 0.5)) return false;
    }
  }
  return true;
}
