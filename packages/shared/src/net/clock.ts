/**
 * Clock sync with the server, like NTP (KONZEPT.md, section 3.2).
 *
 * The client sends its time t0, the server answers with its time ts, the
 * client receives the answer at t1:
 *   offset    = ts - (t0 + t1) / 2
 *   roundtrip = t1 - t0
 * Only the samples with the shortest roundtrip are used, because they have the
 * smallest error. The error of one sample is at most roundtrip / 2. When a new
 * sample is further away than that, a clock jumped: on some phones the clock of
 * the browser stands still while the phone is locked. Then the old samples go.
 *
 * This file does not read a clock. The caller gives all times in ms.
 */
export interface ClockSample {
  offset: number;
  rtt: number;
  /** Local receive time t1. */
  at: number;
}

/** Tolerance in the check for a jump of the clock, in ms. */
const JUMP_MS = 50;
/** Samples with a roundtrip above two times the shortest one plus this value, in ms, do not count. */
const SLOW_MS = 10;

export class ClockSync {
  private samples: ClockSample[] = [];
  private _offset = 0;
  private _rtt = Infinity;
  /** Longest roundtrip of the samples in the estimate. */
  private usedRtt = 0;

  /**
   * @param keep number of recent samples that are kept (the window also follows a slow drift)
   * @param best number of samples with the shortest roundtrip that make the estimate
   */
  constructor(
    private readonly keep = 40,
    private readonly best = 5,
  ) {}

  add(t0: number, ts: number, t1: number): void {
    const rtt = t1 - t0;
    if (!(rtt >= 0)) return;
    const offset = ts - (t0 + t1) / 2;
    if (this.samples.length > 0 && Math.abs(offset - this._offset) > (rtt + this.usedRtt) / 2 + JUMP_MS) this.samples = [];
    this.samples.push({ offset, rtt, at: t1 });
    if (this.samples.length > this.keep) this.samples.shift();
    this.update();
  }

  private update(): void {
    const sorted = [...this.samples].sort((a, b) => a.rtt - b.rtt);
    // While a page loads, the answers can wait for seconds. A few such samples must not spoil a good one.
    const limit = (sorted[0] as ClockSample).rtt * 2 + SLOW_MS;
    const used = sorted.slice(0, this.best).filter((s) => s.rtt <= limit);
    let sum = 0;
    for (const s of used) sum += s.offset;
    this._offset = sum / used.length;
    this._rtt = (used[0] as ClockSample).rtt;
    this.usedRtt = (used[used.length - 1] as ClockSample).rtt;
  }

  /** Number of samples so far (up to keep). */
  get count(): number {
    return this.samples.length;
  }

  /** Server time minus local time, in ms. */
  get offset(): number {
    return this._offset;
  }

  /** Shortest roundtrip in the window, in ms. Half of it is the upper limit of the error. */
  get rtt(): number {
    return this._rtt;
  }

  /** Server time for a local time. */
  serverTime(local: number): number {
    return local + this._offset;
  }

  reset(): void {
    this.samples = [];
    this._offset = 0;
    this._rtt = Infinity;
  }
}
