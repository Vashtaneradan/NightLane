import { screenDirection, seamsOf, type TileRect } from '@nightlane/shared';

/** Edges of the screen, in the order of the screen directions of the layout: clockwise from the top. */
export const EDGES = ['top', 'right', 'bottom', 'left'] as const;
export type Edge = (typeof EDGES)[number];

/** Part of an edge of the own screen that touches another device. */
export interface EdgeSpan {
  edge: Edge;
  /** Tile of the other device. */
  tile: number;
  /** Start and end along the edge, 0 to 1: from the left on the top and bottom edge, from the top on the left and right edge. */
  from: number;
  to: number;
}

/**
 * Parts of the own screen edges that touch another device (KONZEPT.md, section
 * 8.5). More than one device can lie at the same edge, then each device has its
 * own part. rotation is the rotation of the screen as the player sees it now.
 */
export function edgeSpans(tiles: readonly TileRect[], own: number, rotation: number): EdgeSpan[] {
  const mine = tiles.find((t) => t.tile === own);
  if (!mine) return [];
  const turn = screenDirection(rotation, 0);
  /** Point of the world on the own screen, 0 to 1 from the left and from the top. */
  const onScreen = (x: number, y: number): { x: number; y: number } => {
    const u = (x - mine.x) / mine.w;
    const v = 1 - (y - mine.y) / mine.h;
    if (turn === 1) return { x: 1 - v, y: u };
    if (turn === 2) return { x: 1 - u, y: 1 - v };
    if (turn === 3) return { x: v, y: 1 - u };
    return { x: u, y: v };
  };
  const out: EdgeSpan[] = [];
  for (const s of seamsOf(tiles)) {
    if (s.a !== own && s.b !== own) continue;
    const dir = s.a === own ? s.dir : (s.dir + 2) % 4;
    const edge = EDGES[screenDirection(turn, dir)];
    const axis = edge === 'top' || edge === 'bottom' ? 'x' : 'y';
    const p = onScreen(s.x1, s.y1)[axis];
    const q = onScreen(s.x2, s.y2)[axis];
    out.push({ edge, tile: s.a === own ? s.b : s.a, from: Math.max(0, Math.min(p, q)), to: Math.min(1, Math.max(p, q)) });
  }
  return out.sort((a, b) => EDGES.indexOf(a.edge) - EDGES.indexOf(b.edge) || a.from - b.from);
}

export interface Point {
  x: number;
  y: number;
}

/** Steps of the search for the place of a label, across and down. */
const STEPS_X = 10;
const STEPS_Y = 24;
/** Space between a label and the border of its tile, in px. */
const LABEL_MARGIN = 3;
/** More free space than this between a label and the road is not better, in px. */
const ENOUGH = 6;
/** Cost of a label at the border of its tile instead of the middle, in px of free space. */
const OFF_CENTER = 24;

/**
 * Place for the name of a player on the map: the center of a label of the size
 * box in the tile. The label keeps away from the road and stays near the middle
 * of the tile. All values are in px on the screen, y goes down. road is the
 * center line of the track.
 */
export function labelSpot(tile: Point & { w: number; h: number }, box: { w: number; h: number }, road: readonly Point[], roadWidth: number): Point {
  const middle = { x: tile.x + tile.w / 2, y: tile.y + tile.h / 2 };
  const roomX = Math.max(0, tile.w - box.w - 2 * LABEL_MARGIN);
  const roomY = Math.max(0, tile.h - box.h - 2 * LABEL_MARGIN);
  let best = middle;
  let bestScore = -Infinity;
  for (let i = 0; i <= STEPS_X; i++) {
    for (let k = 0; k <= STEPS_Y; k++) {
      const x = middle.x + roomX * (i / STEPS_X - 0.5);
      const y = middle.y + roomY * (k / STEPS_Y - 0.5);
      let near = Infinity;
      for (const p of road) {
        const dx = Math.max(0, Math.abs(p.x - x) - box.w / 2);
        const dy = Math.max(0, Math.abs(p.y - y) - box.h / 2);
        near = Math.min(near, dx * dx + dy * dy);
      }
      const free = Math.min(ENOUGH, Math.sqrt(near) - roadWidth / 2);
      const off = Math.abs(x - middle.x) / tile.w + Math.abs(y - middle.y) / tile.h;
      const score = free - off * OFF_CENTER;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }
  return best;
}
