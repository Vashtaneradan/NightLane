/**
 * Light wave of the winner (KONZEPT.md, section 8.3). When the race is over, a
 * ring of light in the color of the winner starts at the finish line and goes
 * over all devices.
 *
 * Each device calculates the ring on its own, from the time of the server and
 * the place of the devices on the table in mm. So the ring leaves one screen
 * and comes into the next one like one wave, also over the frames of the
 * devices.
 */

/**
 * Time from the end of the race on the server to the start of the wave, in ms.
 * By then all devices have the result, and FINISH is on the screen.
 */
export const WAVE_DELAY_MS = 600;
/** Length of the light behind the front of the wave, in mm. */
export const WAVE_TAIL_MM = 70;
/** Length of the light in front of it, in mm. */
export const WAVE_LEAD_MM = 7;
/** Speed of the wave in mm/s. On a very small or a very large table, the time limits below change it. */
const WAVE_SPEED = 170;
const MIN_WAVE_MS = 1300;
/** The wave must be over before the result comes (FINISH_SHOW_MS in session.ts). */
const MAX_WAVE_MS = 2600;

export interface WinWave {
  /** Center of the ring in world mm. */
  x: number;
  y: number;
  /** Server time of the start and of the end, in ms. */
  startAt: number;
  endAt: number;
  /** Radius of the front at the end, in mm: then the light behind it is off the last screen too. */
  reach: number;
}

/** Distance from a point to the farthest corner of all tiles, in mm. */
export function farthest(from: { x: number; y: number }, tiles: readonly { x: number; y: number; w: number; h: number }[]): number {
  let far = 0;
  for (const t of tiles) {
    const dx = Math.max(Math.abs(t.x - from.x), Math.abs(t.x + t.w - from.x));
    const dy = Math.max(Math.abs(t.y - from.y), Math.abs(t.y + t.h - from.y));
    far = Math.max(far, Math.hypot(dx, dy));
  }
  return far;
}

/** Wave from a point in world mm over all tiles. endedAt is the server time of the end of the race. */
export function winWave(
  from: { x: number; y: number },
  tiles: readonly { x: number; y: number; w: number; h: number }[],
  endedAt: number,
): WinWave {
  const reach = farthest(from, tiles) + WAVE_TAIL_MM;
  const ms = Math.min(MAX_WAVE_MS, Math.max(MIN_WAVE_MS, (reach / WAVE_SPEED) * 1000));
  const startAt = endedAt + WAVE_DELAY_MS;
  return { x: from.x, y: from.y, startAt, endAt: startAt + ms, reach };
}

/** Part of the wave that is done at a server time, 0 to 1. Null before the start and after the end. */
function progress(wave: WinWave, now: number): number | null {
  const k = (now - wave.startAt) / (wave.endAt - wave.startAt);
  return k >= 0 && k <= 1 ? k : null;
}

/** Radius of the front in mm at a server time. Null while there is no wave. */
export function waveFront(wave: WinWave, now: number): number | null {
  const k = progress(wave, now);
  return k === null ? null : k * wave.reach;
}

/**
 * Brightness of the calm version, 0 to 1. When a device asks for less motion,
 * its whole screen gets the color softly and loses it again, and nothing moves.
 */
export function waveCalm(wave: WinWave, now: number): number {
  const k = progress(wave, now);
  return k === null ? 0 : Math.sin(k * Math.PI) ** 2;
}
