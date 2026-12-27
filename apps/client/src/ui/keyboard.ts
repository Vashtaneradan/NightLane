/** Not less than this, so the guess below never makes the free part too small, in CSS px. */
const MIN_FREE = 180;

/**
 * Height at the top of the screen that the keyboard of a phone does not cover,
 * in CSS px. full: height of the page, seen: height that the browser shows now.
 *
 * Before the keyboard is there, a touch device gets a guess. Thus the browser
 * does not move the page when the keyboard comes, and the content stays where it is.
 */
export function freeHeight(full: number, seen: number, across: boolean, touch: boolean): number {
  if (!touch) return Math.min(full, seen);
  return Math.min(seen, Math.max(MIN_FREE, full * (across ? 0.45 : 0.55)));
}
