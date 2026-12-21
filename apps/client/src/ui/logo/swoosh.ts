/**
 * Screen change with the logo gliders (KONZEPT.md, section 8.5): the Stiletto and
 * the Shuriken swoosh past each other diagonally over the whole screen, and while
 * they pass, the new screen fades in. Unit: CSS pixels.
 */
import { LANE_DIR, LANE_NORMAL } from './geometry.ts';

/** Duration of the flight over the screen, in ms. */
export const SWOOSH_MS = 900;
/** Trail length and trail width, in path units of a glider. */
export const SWOOSH_TRAIL = 700;
export const SWOOSH_TRAIL_WIDTH = 22;

export interface SwooshPlan {
  /** Pixels per path unit of a glider. */
  scale: number;
  /** Start and end of the flight of the teal glider: center points in px. */
  a: { from: { x: number; y: number }; to: { x: number; y: number } };
  /** The same for the magenta glider, which flies the other way. */
  b: { from: { x: number; y: number }; to: { x: number; y: number } };
  /** The new screen fades in from this time (ms after the start), for fadeMs. */
  fadeAt: number;
  fadeMs: number;
}

/** The flight for a screen of w × h px. The two gliders pass each other in the middle. */
export function swooshPlan(w: number, h: number): SwooshPlan {
  const size = Math.min(w, h);
  // About 95 px long on a phone, larger on a tablet.
  const scale = Math.min(1.8, Math.max(0.8, size / 380));
  const lane = 34 * Math.max(1, size / 360);
  const half = Math.hypot(w, h) / 2;
  // From outside the screen; at the end the trail is outside too.
  const from = -(half + 60 * scale);
  const to = half + (SWOOSH_TRAIL + 60) * scale;
  const at = (side: 1 | -1, s: number) => ({
    x: w / 2 + side * (LANE_NORMAL.x * lane + LANE_DIR.x * s),
    y: h / 2 + side * (LANE_NORMAL.y * lane + LANE_DIR.y * s),
  });
  const cross = -from / (to - from);
  return {
    scale,
    a: { from: at(1, from), to: at(1, to) },
    b: { from: at(-1, from), to: at(-1, to) },
    fadeAt: Math.max(0, (cross - 0.12) * SWOOSH_MS),
    fadeMs: 0.3 * SWOOSH_MS,
  };
}
