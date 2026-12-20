/**
 * Device layout from a template and the tile choice of each device
 * (KONZEPT.md, section 6).
 *
 * World coordinates are in mm, x to the right (east), y up (north), seen from
 * the host. Between two screens there is a gap: the frames of the two devices
 * (section 6.4). The track goes on over the gap, but there the gliders are
 * not visible.
 */

/**
 * How the devices lie: "line" in the order of the tiles, "free" from the edge
 * links of the players (freeLayout.ts). "twoLines" is a fixed layout for tests
 * and the solo view.
 */
export type Template = 'line' | 'twoLines' | 'free';

export const TEMPLATES: readonly Template[] = ['line', 'twoLines'];

export const TEMPLATE_NAMES: Record<Template, string> = { line: 'Eine Linie', twoLines: 'Zwei Linien', free: 'Freie Anordnung' };

/**
 * Direction on the screen that points to the top of the template, in
 * clockwise quarter turns: 0 = the top edge of the screen, 1 = the right edge,
 * 2 = the bottom edge, 3 = the left edge.
 */
export type Rotation = 0 | 1 | 2 | 3;

/** Typical size of a CSS pixel on a phone, in mm (KONZEPT.md, section 6.3). */
export const DEFAULT_MM_PER_PX = 0.16;

/**
 * Frame of a device around its display, in mm, when the device does not know
 * it (KONZEPT.md, section 6.4). Two phones side by side then have a gap of
 * 5 mm between their screens.
 */
export const DEFAULT_BEZEL_MM = 2.5;

/** Frame of an iPad around its display, in mm (about 8.5 to 10.5 mm). */
export const IPAD_BEZEL_MM = 9.5;

/** Largest frame that a device can give, in mm. */
export const MAX_BEZEL_MM = 20;

/** Largest browser bar (address bar, status bar) that a device can give, in mm. */
export const MAX_CHROME_MM = 40;

/** Largest number of devices in one room. */
export const MAX_DEVICES = 6;

export interface DeviceSetup {
  /** Tile of the template, from 0. */
  tile: number;
  rotation: Rotation;
  /** Size of the viewport in CSS pixels, when the device chose the tile. */
  widthPx: number;
  heightPx: number;
  mmPerPx: number;
  /** Frame around the display in mm. Default DEFAULT_BEZEL_MM. */
  bezelMm?: number | undefined;
  /**
   * Height of the screen that the browser uses for its bars (status bar,
   * address bar), in mm along the long side of the viewport. Half of it counts
   * at each end. Default 0 (full screen).
   */
  chromeMm?: number | undefined;
}

/** Area of one device in world mm. x and y are the lower left corner. */
export interface TileRect {
  tile: number;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: Rotation;
  /** Part of the device around the screen, in world mm: on the west and east side, and on the south and north side. */
  frameX?: number | undefined;
  frameY?: number | undefined;
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Size of the device in world mm. A device turned by a quarter turn changes width and height. */
export function tileSize(d: DeviceSetup): { w: number; h: number } {
  const w = d.widthPx * d.mmPerPx;
  const h = d.heightPx * d.mmPerPx;
  return d.rotation % 2 === 0 ? { w, h } : { w: h, h: w };
}

/**
 * Part of the device around its screen in world mm: x on the west and east
 * side, y on the south and north side. The frame is on all sides, the browser
 * bars are at the ends of the long side of the viewport.
 */
export function frameOf(d: DeviceSetup): { x: number; y: number } {
  const bezel = clamp(d.bezelMm ?? DEFAULT_BEZEL_MM, 0, MAX_BEZEL_MM);
  const chrome = clamp(d.chromeMm ?? 0, 0, MAX_CHROME_MM) / 2;
  const tall = d.heightPx >= d.widthPx;
  // Frame along the screen x and y of the device, before the rotation.
  const sx = bezel + (tall ? 0 : chrome);
  const sy = bezel + (tall ? chrome : 0);
  return d.rotation % 2 === 0 ? { x: sx, y: sy } : { x: sy, y: sx };
}

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;
}

/**
 * Template "Eine Linie": the devices lie side by side from west to east, in
 * the order of their tiles. The devices touch, so between two screens there
 * is the frame of both devices. Devices of different size lie on a common
 * centerline y = 0 (KONZEPT.md, section 6.3).
 */
export function lineLayout(devices: readonly DeviceSetup[]): TileRect[] {
  const sorted = [...devices].sort((a, b) => a.tile - b.tile);
  const out: TileRect[] = [];
  // West edge of the next device.
  let x = 0;
  for (const d of sorted) {
    const { w, h } = tileSize(d);
    const f = frameOf(d);
    out.push({ tile: d.tile, x: x + f.x, y: -h / 2, w, h, rotation: d.rotation, frameX: f.x, frameY: f.y });
    x += w + 2 * f.x;
  }
  return out;
}

/**
 * Template "Zwei Linien" (KONZEPT.md, section 6.1): the first half of the
 * tiles (rounded up) lie side by side in the upper line, the others in the
 * lower line. Both lines start at the west edge x = 0. The devices of the
 * upper line stand on y = 0, the devices of the lower line hang from y = 0, so
 * the two lines touch. Between the screens are the frames of the devices.
 */
export function twoLineLayout(devices: readonly DeviceSetup[]): TileRect[] {
  const sorted = [...devices].sort((a, b) => a.tile - b.tile);
  const upper = upperCount(sorted.length);
  const out: TileRect[] = [];
  let xUp = 0;
  let xDown = 0;
  sorted.forEach((d, i) => {
    const { w, h } = tileSize(d);
    const f = frameOf(d);
    const frame = { frameX: f.x, frameY: f.y };
    if (i < upper) {
      out.push({ tile: d.tile, x: xUp + f.x, y: f.y, w, h, rotation: d.rotation, ...frame });
      xUp += w + 2 * f.x;
    } else {
      out.push({ tile: d.tile, x: xDown + f.x, y: -h - f.y, w, h, rotation: d.rotation, ...frame });
      xDown += w + 2 * f.x;
    }
  });
  return out;
}

/** Number of tiles in the upper line of "Zwei Linien". With an odd number the lower line is shorter. */
export function upperCount(devices: number): number {
  return Math.ceil(devices / 2);
}

/** Layout of a fixed template. A free layout comes from freeLayout. */
export function layoutFor(template: Template, devices: readonly DeviceSetup[]): TileRect[] {
  return template === 'twoLines' ? twoLineLayout(devices) : lineLayout(devices);
}

/** Two devices that touch along an edge. Seams are sorted by a, then b. */
export interface Seam {
  a: number;
  b: number;
  /** World direction from a to b: 0 = north, 1 = east, 2 = south, 3 = west. */
  dir: 0 | 1 | 2 | 3;
  /** Where the two devices touch (in the gap between the two screens), along the part that both screens have, in world mm. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Shortest common edge of two tiles that counts as a seam, in mm. */
const MIN_SEAM_MM = 5;

/** All seams between the devices of a layout. In "Eine Linie" seam i is between tile i and i + 1. */
export function seamsOf(tiles: readonly TileRect[]): Seam[] {
  const out: Seam[] = [];
  const near = (p: number, q: number) => Math.abs(p - q) < 1e-6;
  for (const a of tiles) {
    const ax = a.frameX ?? 0;
    const ay = a.frameY ?? 0;
    for (const b of tiles) {
      if (b.tile <= a.tile) continue;
      const bx = b.frameX ?? 0;
      const by = b.frameY ?? 0;
      // The common part of the two screens.
      const y1 = Math.max(a.y, b.y);
      const y2 = Math.min(a.y + a.h, b.y + b.h);
      const x1 = Math.max(a.x, b.x);
      const x2 = Math.min(a.x + a.w, b.x + b.w);
      // The devices touch where their frames end.
      const east = a.x + a.w + ax;
      const west = a.x - ax;
      const north = a.y + a.h + ay;
      const south = a.y - ay;
      if (near(east, b.x - bx) && y2 - y1 >= MIN_SEAM_MM) out.push({ a: a.tile, b: b.tile, dir: 1, x1: east, y1, x2: east, y2 });
      else if (near(b.x + b.w + bx, west) && y2 - y1 >= MIN_SEAM_MM) out.push({ a: a.tile, b: b.tile, dir: 3, x1: west, y1, x2: west, y2 });
      else if (near(north, b.y - by) && x2 - x1 >= MIN_SEAM_MM) out.push({ a: a.tile, b: b.tile, dir: 0, x1, y1: north, x2, y2: north });
      else if (near(b.y + b.h + by, south) && x2 - x1 >= MIN_SEAM_MM) out.push({ a: a.tile, b: b.tile, dir: 2, x1, y1: south, x2, y2: south });
    }
  }
  return out.sort((p, q) => p.a - q.a || p.b - q.b);
}

/**
 * Screens with the gaps to their neighbors: each side of a tile that touches
 * another device goes to the edge of the device. The road may cross these
 * areas, also when the gliders are not visible there.
 */
export function cellsOf(tiles: readonly TileRect[], seams: readonly Seam[] = seamsOf(tiles)): TileRect[] {
  return tiles.map((t) => {
    let { x, y, w, h } = t;
    const fx = t.frameX ?? 0;
    const fy = t.frameY ?? 0;
    const sides = new Set<number>();
    for (const s of seams) {
      if (s.a === t.tile) sides.add(s.dir);
      if (s.b === t.tile) sides.add((s.dir + 2) % 4);
    }
    if (sides.has(1)) w += fx;
    if (sides.has(3)) {
      x -= fx;
      w += fx;
    }
    if (sides.has(0)) h += fy;
    if (sides.has(2)) {
      y -= fy;
      h += fy;
    }
    return { ...t, x, y, w, h };
  });
}

/** Number of tiles in a template for a number of devices. */
export function tileCount(_template: Template, devices: number): number {
  return Math.max(1, Math.min(MAX_DEVICES, devices));
}

export function boundsOf(tiles: readonly TileRect[]): Box {
  const b: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const t of tiles) {
    if (t.x < b.minX) b.minX = t.x;
    if (t.y < b.minY) b.minY = t.y;
    if (t.x + t.w > b.maxX) b.maxX = t.x + t.w;
    if (t.y + t.h > b.maxY) b.maxY = t.y + t.h;
  }
  return b;
}

/**
 * Largest box around the centerline y = 0 that is on a screen at each x.
 * In a line this is the full length and the height of the lowest device.
 */
export function lineCore(tiles: readonly TileRect[]): Box {
  const b = boundsOf(tiles);
  let half = Infinity;
  for (const t of tiles) {
    const top = t.y + t.h;
    const bottom = -t.y;
    if (top < half) half = top;
    if (bottom < half) half = bottom;
  }
  return { minX: b.minX, minY: -half, maxX: b.maxX, maxY: half };
}

/**
 * Screen direction for a world direction, as clockwise quarter turns from the
 * top edge of the screen. World directions: 0 = north, 1 = east, 2 = south,
 * 3 = west.
 */
export function screenDirection(rotation: number, worldDirection: number): Rotation {
  return ((((rotation + worldDirection) % 4) + 4) % 4) as Rotation;
}
