/**
 * Full screen without the address bar (KONZEPT.md, section 9).
 *
 * - Android, desktop and iPad: Fullscreen API (on Safari with the webkit
 *   prefix). The browser shows its own way to leave the full screen.
 * - iPhone has no Fullscreen API. There the page goes full screen when it is
 *   opened from the home screen (web app manifest, display "fullscreen").
 */

interface WebkitDocument {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

const doc = document as Document & WebkitDocument;

/** True when the browser can show the page in full screen. */
export function fullscreenSupported(): boolean {
  return doc.fullscreenEnabled === true || doc.webkitFullscreenEnabled === true;
}

/** True when the page is in full screen now, also when it runs as a web app from the home screen. */
export function isFullscreen(): boolean {
  return !!(doc.fullscreenElement ?? doc.webkitFullscreenElement) || runsAsApp();
}

/** True when the page was opened from the home screen as a web app. */
export function runsAsApp(): boolean {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone || window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
}

/** True on an iPhone or iPod: no Fullscreen API, but "Zum Home-Bildschirm" works. */
export function canAddToHomeScreen(): boolean {
  return /iPhone|iPod/.test(navigator.userAgent) && !runsAsApp();
}

/** Go to full screen, or leave it. Call it from a click or a tap. */
export async function toggleFullscreen(): Promise<void> {
  try {
    if (doc.fullscreenElement ?? doc.webkitFullscreenElement) {
      if (doc.exitFullscreen) await doc.exitFullscreen();
      else await doc.webkitExitFullscreen?.();
      return;
    }
    const root = document.documentElement as HTMLElement & WebkitElement;
    if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: 'hide' });
    else await root.webkitRequestFullscreen?.();
  } catch {
    // The browser refused (for example without a tap). Nothing to do.
  }
}

/** Call f when the full screen starts or ends. Returns a function that stops it. */
export function onFullscreenChange(f: () => void): () => void {
  document.addEventListener('fullscreenchange', f);
  document.addEventListener('webkitfullscreenchange', f);
  return () => {
    document.removeEventListener('fullscreenchange', f);
    document.removeEventListener('webkitfullscreenchange', f);
  };
}

/**
 * Go to full screen at the first tap on a touch device (KONZEPT.md, section 9).
 * Browsers allow it only in a tap or a click. When the player leaves the full
 * screen later, it stays off: the button can switch it on again. Returns a
 * function that removes the handlers.
 */
export function fullscreenAtFirstTap(): () => void {
  if (navigator.maxTouchPoints === 0 || !fullscreenSupported() || isFullscreen()) return () => {};
  const types = ['touchend', 'click'] as const;
  const stop = (): void => {
    for (const type of types) document.removeEventListener(type, onTap, true);
  };
  const onTap = (e: Event): void => {
    stop();
    // A tap on the full-screen button: the button does it.
    if (e.target instanceof Element && e.target.closest('.full')) return;
    if (!isFullscreen()) void toggleFullscreen();
  };
  for (const type of types) document.addEventListener(type, onTap, true);
  return stop;
}
