/**
 * Where the start line is (KONZEPT.md, section 8.3). Before the start, the
 * table gets dark and only the start line stays in the light. With each number
 * of the countdown, a ring of light closes on the start line. At the start, the
 * light goes over the whole table again.
 *
 * All values come from the seconds until the start and from the places on the
 * table in mm. So all devices show the same picture without a message.
 */
/** The light starts to close this many seconds before the start, and it needs this time. */
const CLOSE_AT_S = 2.95;
const CLOSE_S = 0.75;
/** After the start, the light is on the whole table again after this time in s. */
export const OPEN_S = 0.38;
/** Darkness of the table around the start line, 0 to 1. The road is still visible. */
const DARKNESS = 0.8;
/** Light around the road at the start line, and the width of its soft edge, in mm at zoom 1. */
const LIGHT_MM = 13;
const EDGE_MM = 16;
/** Width of the soft edge while the light is large, in mm. */
const WIDE_EDGE_MM = 120;
/** The ring needs this time to the start line, in s. For the rest of the second there is no ring. */
const RING_S = 0.92;
/** Length of the light behind the front of the ring, in mm: at the edge of the table and at the start line. */
const RING_TAIL_MM = [76, 26] as const;
/** The front is this far in the light of the ring, in mm. It gets no hard edge. */
export const RING_LEAD_MM = 5;
/** The light at the start line flashes when a ring arrives. The flash gets weaker with this rate (1/s). */
const FLASH_DECAY = 5;

export interface StartLight {
  /** Radius of the light around the start line, and of the end of its soft edge, in mm. */
  inner: number;
  outer: number;
  /** Darkness outside of the light, 0 to 1. */
  dark: number;
}

const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const smooth = (v: number): number => {
  const t = clamp(v);
  return t * t * (3 - 2 * t);
};

/**
 * Light around the start line, startIn seconds before the start (negative
 * after it). Null while the whole table has its light. reach is the distance
 * from the start line to the farthest corner of the devices, width is the width
 * of the road in mm. calm: for a device that asks for less motion. Then the
 * light keeps its size, and only the darkness comes and goes.
 */
export function startLight(startIn: number, reach: number, width: number, zoom: number, calm: boolean): StartLight | null {
  const k = startIn > 0 ? smooth((CLOSE_AT_S - startIn) / CLOSE_S) : 1 - clamp(-startIn / OPEN_S);
  if (k <= 0) return null;
  const size = calm ? 1 : k;
  const inner = mix(reach + 30, width / 2 + LIGHT_MM * zoom, size);
  return { inner, outer: inner + mix(WIDE_EDGE_MM, EDGE_MM * zoom, size), dark: DARKNESS * (calm ? k : Math.min(1, k * 1.6)) };
}

/** Brightness of the start line, 0 to 1. After the start, it goes out. */
export function lineLight(startIn: number): number {
  return startIn > 0 ? 1 : clamp(1 + startIn / OPEN_S);
}

export interface StartRing {
  /** Radius of the bright front and of the end of the light behind it, in mm. The light is on the outer side. */
  front: number;
  end: number;
  /** Brightness, 0 to 1. */
  light: number;
}

/**
 * The ring that closes on the start line, startIn seconds before the start. It
 * comes from the edge of the table and arrives together with the next number.
 * Null while there is no ring.
 */
export function startRing(startIn: number, reach: number): StartRing | null {
  if (startIn <= 0) return null;
  const k = (Math.ceil(startIn) - startIn) / RING_S;
  if (k >= 1) return null;
  const front = reach * (1 - k) ** 1.35;
  return { front, end: front + mix(RING_TAIL_MM[1], RING_TAIL_MM[0], 1 - k), light: Math.min(1, k * 6) * mix(0.55, 1, k) };
}

/** Flash of the light at the start line, 1 when a ring arrives, then down to 0. */
export function startFlash(startIn: number): number {
  const since = startIn > 0 ? Math.ceil(startIn) - startIn : -startIn;
  return Math.exp(-since * FLASH_DECAY);
}
