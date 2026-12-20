/**
 * Device layout from a template and the tile choice of each device
 * (KONZEPT.md, section 6).
 *
 * World coordinates are in mm, x to the right (east), y up (north), seen from
 * the host. There are no gaps between the devices (section 6.4): the world is
 * only the screens, side by side.
 */

export type Template = 'line';

/**
 * Direction on the screen that points to the top of the template, in
 * clockwise quarter turns: 0 = the top edge of the screen, 1 = the right edge,
 * 2 = the bottom edge, 3 = the left edge.
 */
export type Rotation = 0 | 1 | 2 | 3;

/** Typical size of a CSS pixel on a phone, in mm (KONZEPT.md, section 6.3). */
export const DEFAULT_MM_PER_PX = 0.16;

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
}

/** Area of one device in world mm. x and y are the lower left corner. */
export interface TileRect {
  tile: number;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: Rotation;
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
 * Template "Eine Linie": the devices lie side by side from west to east, in
 * the order of their tiles, without gaps. Devices of different size lie on a
 * common centerline y = 0 (KONZEPT.md, section 6.3).
 */
export function lineLayout(devices: readonly DeviceSetup[]): TileRect[] {
  const sorted = [...devices].sort((a, b) => a.tile - b.tile);
  const out: TileRect[] = [];
  let x = 0;
  for (const d of sorted) {
    const { w, h } = tileSize(d);
    out.push({ tile: d.tile, x, y: -h / 2, w, h, rotation: d.rotation });
    x += w;
  }
  return out;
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
