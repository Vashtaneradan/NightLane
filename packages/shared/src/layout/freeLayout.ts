/**
 * Free layout from edge links (KONZEPT.md, section 6.5): the players connect
 * two devices with two fingers, one finger on the edge of each device, at the
 * same time. From the two taps the layout gets the edges that touch, the
 * offset along the edge and the turn of the second device. The devices can
 * lie in any orientation.
 *
 * World coordinates as in layout.ts: mm, x to the east, y to the north.
 */
import { frameOf, MAX_DEVICES, tileSize, type DeviceSetup, type Rotation, type TileRect } from './layout.ts';

/** A tap on the edge of a screen, in CSS pixels from the top left corner of the viewport. */
export interface EdgeTap {
  tile: number;
  /** Screen edge: 0 = top, 1 = right, 2 = bottom, 3 = left. */
  edge: Rotation;
  x: number;
  y: number;
}

/** Two taps at the same time on two devices: the two edges touch, the two fingers were side by side. */
export interface EdgeLink {
  a: EdgeTap;
  b: EdgeTap;
}

/**
 * The layout aligns a device with the edges of the devices that it has
 * already placed when the difference is at most this, in mm. Two fingers side
 * by side are not more exact than this.
 */
export const SNAP_MM = 12;

/** Two taps on two devices make a link when their server times differ by at most this, in ms. */
export const TAP_WINDOW_MS = 300;

/** Largest number of edge links in a room. Older links go first. */
export const MAX_LINKS = 24;

/** Gap between the connected devices and the devices without a link, in mm. */
const LOOSE_GAP_MM = 30;

export interface FreeLayout {
  tiles: TileRect[];
  /** Tiles without a link to the largest connected group, sorted. */
  loose: number[];
}

/** Nearest screen edge of a point in the viewport (0 = top, 1 = right, 2 = bottom, 3 = left). */
export function nearestEdge(x: number, y: number, widthPx: number, heightPx: number): Rotation {
  const d = [y, widthPx - x, heightPx - y, x];
  let best = 0;
  for (let i = 1; i < 4; i++) if ((d[i] as number) < (d[best] as number)) best = i;
  return best as Rotation;
}

/** World direction (0 = north, 1 = east, 2 = south, 3 = west) of a screen edge of a device with this rotation. */
export function edgeDirection(rotation: number, edge: number): number {
  return (((edge - rotation) % 4) + 4) % 4;
}

/** Unit vectors of the world directions: 0 = north, 1 = east, 2 = south, 3 = west. */
const NORMAL = [
  { x: 0, y: 1 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: -1, y: 0 },
] as const;

/** cos and sin of a clockwise quarter turn on the screen. */
const TURN = [
  { c: 1, s: 0 },
  { c: 0, s: 1 },
  { c: -1, s: 0 },
  { c: 0, s: -1 },
] as const;

/**
 * Offset in world mm from the center of the screen to a point on the screen,
 * for a device with a rotation (the same transform as the renderer).
 */
function screenToWorld(d: DeviceSetup, rotation: Rotation, x: number, y: number): { x: number; y: number } {
  const u = x - d.widthPx / 2;
  const v = y - d.heightPx / 2;
  const { c, s } = TURN[rotation];
  return { x: (u * c + v * s) * d.mmPerPx, y: -(-u * s + v * c) * d.mmPerPx };
}

/** The tap moved onto its edge line and into the length of the edge. */
function onEdge(d: DeviceSetup, tap: EdgeTap): { x: number; y: number } {
  const x = Math.min(d.widthPx, Math.max(0, Number.isFinite(tap.x) ? tap.x : 0));
  const y = Math.min(d.heightPx, Math.max(0, Number.isFinite(tap.y) ? tap.y : 0));
  if (tap.edge === 0) return { x, y: 0 };
  if (tap.edge === 1) return { x: d.widthPx, y };
  if (tap.edge === 2) return { x, y: d.heightPx };
  return { x: 0, y };
}

/** Frame of the device on one screen edge, in mm. */
function edgeFrame(d: DeviceSetup, edge: number): number {
  const f = frameOf({ ...d, rotation: 0 });
  return edge % 2 === 1 ? f.x : f.y;
}

interface Placed {
  d: DeviceSetup;
  rotation: Rotation;
  /** Center of the screen in world mm. */
  cx: number;
  cy: number;
}

/** Outer box of the device (screen and frame) in world mm. */
function caseBox(p: Placed): { minX: number; maxX: number; minY: number; maxY: number } {
  const { w, h } = tileSize({ ...p.d, rotation: p.rotation });
  const f = frameOf({ ...p.d, rotation: p.rotation });
  return { minX: p.cx - w / 2 - f.x, maxX: p.cx + w / 2 + f.x, minY: p.cy - h / 2 - f.y, maxY: p.cy + h / 2 + f.y };
}

/**
 * Smallest shift along one axis that aligns the device with an edge or the
 * center of a placed device, or that lets the two devices touch. 0 when no
 * shift is at most SNAP_MM.
 */
function snapShift(lo: number, hi: number, others: readonly { lo: number; hi: number; partner: boolean }[]): number {
  let best = 0;
  let bestAbs = SNAP_MM + 1e-9;
  for (const o of others) {
    const shifts = [o.lo - lo, o.hi - hi, (o.lo + o.hi) / 2 - (lo + hi) / 2];
    // Touch at a corner only with other devices: the partner shares the edge.
    if (!o.partner) shifts.push(o.hi - lo, o.lo - hi);
    for (const s of shifts) {
      if (Math.abs(s) < bestAbs) {
        best = s;
        bestAbs = Math.abs(s);
      }
    }
  }
  return best;
}

/**
 * Layout from the edge links. The first tile of the largest connected group
 * keeps rotation 0 and lies at the origin. Each link places the second device
 * so that its edge touches the edge of the first device (frame to frame) and
 * the two taps are side by side. Along the edge, the device then aligns with
 * the edges of the placed devices when the difference is at most SNAP_MM.
 * A pair with more than one link uses the last link. Devices without a link
 * lie in a row east of the others, with a gap, and are in loose.
 */
export function freeLayout(devices: readonly DeviceSetup[], links: readonly EdgeLink[]): FreeLayout {
  const sorted = [...devices].sort((a, b) => a.tile - b.tile).slice(0, MAX_DEVICES);
  const byTile = new Map(sorted.map((d) => [d.tile, d]));
  // The last link of each pair, in the order of the links.
  const pairs = new Map<string, EdgeLink>();
  for (const l of links) {
    if (l.a.tile === l.b.tile || !byTile.has(l.a.tile) || !byTile.has(l.b.tile)) continue;
    const key = l.a.tile < l.b.tile ? `${l.a.tile}-${l.b.tile}` : `${l.b.tile}-${l.a.tile}`;
    pairs.delete(key);
    pairs.set(key, l);
  }
  const usable = [...pairs.values()];

  // Connected groups; the largest one (then the one with the lowest tile) is placed.
  const group = new Map<number, number>();
  for (const d of sorted) {
    if (group.has(d.tile)) continue;
    group.set(d.tile, d.tile);
    const queue = [d.tile];
    while (queue.length > 0) {
      const t = queue.shift() as number;
      for (const l of usable) {
        const other = l.a.tile === t ? l.b.tile : l.b.tile === t ? l.a.tile : null;
        if (other !== null && !group.has(other)) {
          group.set(other, d.tile);
          queue.push(other);
        }
      }
    }
  }
  let root = (sorted[0] as DeviceSetup | undefined)?.tile ?? 0;
  let rootSize = 0;
  for (const d of sorted) {
    const size = [...group.values()].filter((g) => g === d.tile).length;
    if (size > rootSize) {
      root = d.tile;
      rootSize = size;
    }
  }

  const placed = new Map<number, Placed>();
  const first = byTile.get(root);
  if (first) placed.set(root, { d: first, rotation: 0, cx: 0, cy: 0 });
  // Breadth first: each round places the devices that have a link to a placed device.
  let grew = true;
  while (grew) {
    grew = false;
    for (const l of usable) {
      const aIn = placed.has(l.a.tile);
      const bIn = placed.has(l.b.tile);
      if (aIn === bIn) continue;
      const [from, to] = aIn ? [l.a, l.b] : [l.b, l.a];
      placed.set(to.tile, place(placed.get(from.tile) as Placed, from, byTile.get(to.tile) as DeviceSetup, to, [...placed.values()]));
      grew = true;
    }
  }

  // Devices without a link: in a row east of the others.
  const loose = sorted.filter((d) => !placed.has(d.tile)).map((d) => d.tile);
  let east = placed.size > 0 ? Math.max(...[...placed.values()].map((p) => caseBox(p).maxX)) + LOOSE_GAP_MM : 0;
  for (const t of loose) {
    const d = byTile.get(t) as DeviceSetup;
    const { w } = tileSize({ ...d, rotation: 0 });
    const f = frameOf({ ...d, rotation: 0 });
    placed.set(t, { d, rotation: 0, cx: east + f.x + w / 2, cy: 0 });
    east += w + 2 * f.x + LOOSE_GAP_MM;
  }

  const tiles = sorted.map((d) => {
    const p = placed.get(d.tile) as Placed;
    const { w, h } = tileSize({ ...d, rotation: p.rotation });
    const f = frameOf({ ...d, rotation: p.rotation });
    return { tile: d.tile, x: p.cx - w / 2, y: p.cy - h / 2, w, h, rotation: p.rotation, frameX: f.x, frameY: f.y };
  });
  return { tiles, loose };
}

/** Place device b from the link tap ta on the placed device a and the tap tb on b. */
function place(a: Placed, ta: EdgeTap, b: DeviceSetup, tb: EdgeTap, others: readonly Placed[]): Placed {
  // World direction of the edge of a, and the edge of b looks the other way.
  const dir = edgeDirection(a.rotation, ta.edge);
  const rotation = edgeDirection((dir + 2) % 4, tb.edge) as Rotation;
  const n = NORMAL[dir as 0 | 1 | 2 | 3];
  const pa = onEdge(a.d, ta);
  const oa = screenToWorld(a.d, a.rotation, pa.x, pa.y);
  // The two taps are side by side, with the frames of both devices between them.
  const gap = edgeFrame(a.d, ta.edge) + edgeFrame(b, tb.edge);
  const qx = a.cx + oa.x + n.x * gap;
  const qy = a.cy + oa.y + n.y * gap;
  const pb = onEdge(b, tb);
  const ob = screenToWorld(b, rotation, pb.x, pb.y);
  const p: Placed = { d: b, rotation, cx: qx - ob.x, cy: qy - ob.y };
  // Along the edge: align with the placed devices.
  const box = caseBox(p);
  const boxes = others.map((o) => ({ ...caseBox(o), partner: o === a }));
  if (n.x !== 0) {
    p.cy += snapShift(
      box.minY,
      box.maxY,
      boxes.map((o) => ({ lo: o.minY, hi: o.maxY, partner: o.partner })),
    );
  } else {
    p.cx += snapShift(
      box.minX,
      box.maxX,
      boxes.map((o) => ({ lo: o.minX, hi: o.maxX, partner: o.partner })),
    );
  }
  return p;
}
