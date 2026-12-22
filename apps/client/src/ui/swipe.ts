import { computed, nextTick, onBeforeUnmount, ref } from 'vue';

/** A pointer that moves more than this is a swipe, not a tap, in px. */
const START_PX = 8;
/** A slow swipe must be this long to count, in px. */
const LONG_PX = 48;
/** A fast swipe can be shorter, in px, when it has this speed, in px per ms. */
const SHORT_PX = 20;
const FAST = 0.4;

/** The content goes at least this far to the side when it leaves, in px. */
const OUT_PX = 120;
/** The content gets darker with the way of the finger. After this way it is invisible, in px. */
const FADE_PX = 480;
/** Time after a swipe in which a click is the end of the swipe, in ms. */
const CLICK_MS = 60;
/** Time for the content to leave, in ms. The same time is in the CSS transition. */
const OUT_MS = 120;
/** The wheel events of one swipe on a trackpad come without a longer break than this, in ms. */
const WHEEL_GAP_MS = 180;
/** A swipe on a trackpad must be this long to count, in px. */
const WHEEL_PX = 40;
/** Without an answer after this time, the content comes back, in ms. */
const ANSWER_MS = 800;

/**
 * What a swipe means: 'next' for a swipe to the left, 'back' for a swipe to the
 * right, null for no step. dx and dy are the way of the finger in px, ms is its time.
 */
export function swipeStep(dx: number, dy: number, ms: number): 'next' | 'back' | null {
  const way = Math.abs(dx);
  if (way < Math.abs(dy) * 1.2) return null;
  const fast = way >= SHORT_PX && way / Math.max(1, ms) >= FAST;
  if (way < LONG_PX && !fast) return null;
  return dx < 0 ? 'next' : 'back';
}

/**
 * Swipe through content that another side changes, here the tracks on the map
 * of the lobby (KONZEPT.md, section 8.5). The content follows the finger. After
 * a swipe it leaves to the side, step asks for the change, and the new content
 * comes from the other side when arrived is called. A computer without a touch
 * screen can drag with the mouse, swipe on the trackpad (wheel) or use its
 * arrow keys (go). go can also lead to any other content: step gets its number.
 */
export function useSwipe(enabled: () => boolean, step: (back: boolean, to?: number) => void) {
  /** Place of the content, in px to the right. */
  const shift = ref(0);
  /** The content is out, at the left or right side. */
  const out = ref(false);
  /** The content moves with a transition, not with the finger. */
  const animated = ref(false);

  let start: { id: number; x: number; y: number; at: number } | null = null;
  let dragged = false;
  let swipeEnd = -Infinity;
  /** Step that starts when the content is out. */
  let pending: { back: boolean; to: number | undefined } | null = null;
  /** Step that waits for the new content. */
  let waiting: boolean | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function send(): void {
    if (pending === null) return;
    clearTimeout(timer);
    const { back, to } = pending;
    pending = null;
    waiting = back;
    timer = setTimeout(arrived, ANSWER_MS);
    step(back, to);
  }

  /** The new content is there. */
  function arrived(): void {
    if (waiting === null) return;
    clearTimeout(timer);
    animated.value = false;
    out.value = true;
    shift.value = waiting ? -OUT_PX : OUT_PX;
    waiting = null;
    // The browser must draw the content at the other side first, then it moves to the middle.
    void nextTick(() =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (dragged) return;
          animated.value = true;
          out.value = false;
          shift.value = 0;
        }),
      ),
    );
  }

  function down(ev: PointerEvent): void {
    dragged = false;
    if (!enabled() || !ev.isPrimary || ev.button !== 0) return;
    // A new swipe does not wait for the end of the last one.
    send();
    start = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, at: ev.timeStamp };
  }

  function move(ev: PointerEvent): void {
    if (!start || ev.pointerId !== start.id) return;
    const dx = ev.clientX - start.x;
    if (!dragged) {
      if (Math.abs(dx) < START_PX && Math.abs(ev.clientY - start.y) < START_PX) return;
      dragged = true;
      waiting = null;
      clearTimeout(timer);
      // Only now: with the capture from the start, a tap would not reach the buttons.
      (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
    }
    animated.value = false;
    out.value = false;
    shift.value = dx;
  }

  function up(ev: PointerEvent): void {
    if (!start || ev.pointerId !== start.id) return;
    const { x, y, at } = start;
    start = null;
    if (!dragged) return;
    dragged = false;
    swipeEnd = ev.timeStamp;
    const way = ev.type === 'pointerup' && enabled() ? swipeStep(ev.clientX - x, ev.clientY - y, ev.timeStamp - at) : null;
    animated.value = true;
    if (way === null) {
      shift.value = 0;
      return;
    }
    leave(way === 'back', Math.abs(ev.clientX - x));
  }

  /** The content leaves to the side, then step asks for the new content. */
  function leave(back: boolean, from = 0, to?: number): void {
    pending = { back, to };
    animated.value = true;
    out.value = true;
    shift.value = (back ? 1 : -1) * Math.max(OUT_PX, from);
    timer = setTimeout(send, OUT_MS);
  }

  /** One step without a finger, for example with an arrow key, or a way to the content with the number to. */
  function go(back: boolean, to?: number): void {
    if (!enabled() || start) return;
    // A new step does not wait for the end of the last one.
    send();
    clearTimeout(timer);
    waiting = null;
    leave(back, 0, to);
  }

  /** Two fingers to the side on a trackpad: one step for one swipe, also when the wheel runs on after it. */
  let wheelAt = -Infinity;
  let wheelWay = 0;
  let wheelDone = false;
  function wheel(ev: WheelEvent): void {
    if (!enabled() || Math.abs(ev.deltaX) <= Math.abs(ev.deltaY)) return;
    // Else, the browser goes to the page before.
    ev.preventDefault();
    if (ev.timeStamp - wheelAt > WHEEL_GAP_MS) {
      wheelWay = 0;
      wheelDone = false;
    }
    wheelAt = ev.timeStamp;
    wheelWay += ev.deltaX;
    if (wheelDone || Math.abs(wheelWay) < WHEEL_PX) return;
    wheelDone = true;
    go(wheelWay < 0);
  }

  /** The end of a swipe is no tap on what is under the finger. */
  function click(ev: MouseEvent): void {
    if (ev.timeStamp - swipeEnd > CLICK_MS) return;
    ev.stopPropagation();
    ev.preventDefault();
  }

  onBeforeUnmount(() => clearTimeout(timer));

  const style = computed(() => ({ transform: `translateX(${shift.value}px)`, opacity: out.value ? 0 : Math.max(0, 1 - Math.abs(shift.value) / FADE_PX) }));
  return { style, animated, arrived, go, on: { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up, wheel }, click };
}
