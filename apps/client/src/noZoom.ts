/**
 * No zoom on iOS (KONZEPT.md, section 9). Safari ignores `user-scalable=no`
 * in the viewport. CSS `touch-action: manipulation` stops the double-tap zoom
 * in most cases. These handlers stop the rest:
 *
 * - A second tap within 350 ms: the default action of its touchend is
 *   prevented, so Safari does not zoom. The tap still gives a click.
 * - Pinch: the gesture events of Safari are prevented.
 * - Two fingers on the page: no zoom with touchmove.
 *
 * Text fields keep the default, so the cursor can still be placed.
 */
const DOUBLE_TAP_MS = 350;

/** A touch that moves more than this is a swipe, not a tap, in CSS pixels. */
const TAP_MOVE_PX = 10;

export function blockZoom(): void {
  let lastTap = -Infinity;
  let startX = 0;
  let startY = 0;
  document.addEventListener(
    'touchstart',
    (e) => {
      const t = e.touches[0];
      if (t) {
        startX = t.clientX;
        startY = t.clientY;
      }
    },
    { passive: true },
  );
  document.addEventListener(
    'touchend',
    (e) => {
      const t = e.changedTouches[0];
      if (!t || e.touches.length > 0) return;
      // A swipe (for example in the list of gliders) is not a tap.
      if (Math.abs(t.clientX - startX) > TAP_MOVE_PX || Math.abs(t.clientY - startY) > TAP_MOVE_PX) return;
      const now = e.timeStamp;
      const quick = now - lastTap < DOUBLE_TAP_MS;
      lastTap = now;
      if (!quick || isTextField(e.target)) return;
      e.preventDefault();
      // Without the default action there is no click: send it here.
      const target = e.target;
      if (target instanceof HTMLElement) target.click();
      else if (target instanceof SVGElement) target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    },
    { passive: false },
  );
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  }
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1) e.preventDefault();
    },
    { passive: false },
  );
}

function isTextField(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select') !== null);
}
