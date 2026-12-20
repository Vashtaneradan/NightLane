/**
 * Keeps the screen on while the device is in a room (KONZEPT.md, section 9).
 *
 * Uses the Screen Wake Lock API. The browser releases the lock when the page
 * is hidden, so it is requested again when the page is visible. The API is
 * available only in a secure context (HTTPS or localhost), not over plain
 * HTTP in the local network.
 */
export class WakeLock {
  private sentinel: WakeLockSentinel | null = null;
  private wanted = false;

  /** True when the browser has the API in this context. */
  static get supported(): boolean {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  }

  start(): void {
    if (this.wanted) return;
    this.wanted = true;
    document.addEventListener('visibilitychange', this.onVisible);
    // Some browsers allow the request only after a user gesture: try again at the next tap.
    window.addEventListener('pointerdown', this.onVisible);
    void this.request();
  }

  stop(): void {
    this.wanted = false;
    document.removeEventListener('visibilitychange', this.onVisible);
    window.removeEventListener('pointerdown', this.onVisible);
    void this.sentinel?.release().catch(() => undefined);
    this.sentinel = null;
  }

  private onVisible = (): void => {
    if (this.wanted && !this.sentinel && document.visibilityState === 'visible') void this.request();
  };

  private async request(): Promise<void> {
    if (!WakeLock.supported || this.sentinel || document.visibilityState !== 'visible') return;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (!this.wanted) {
        void sentinel.release();
        return;
      }
      this.sentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.sentinel === sentinel) this.sentinel = null;
      });
    } catch {
      // Refused, for example in power saving mode. The next tap tries again.
    }
  }
}
