import type { InputChange } from './protocol.ts';

/**
 * Gas inputs of all cars over time. Each car has a list of changes sorted by
 * tick. The gas of a car at a tick is the value of its last change at or
 * before that tick. Without a change, the gas is off.
 */
export class InputTimeline {
  private readonly lists: InputChange[][];

  constructor(readonly cars: number) {
    this.lists = Array.from({ length: cars }, () => []);
  }

  /**
   * Add a change. A change with the same car and seq replaces the old one
   * (seq < 0 never replaces). Returns the first tick that the change affects.
   */
  set(change: InputChange): number {
    const list = this.lists[change.car];
    if (!list) return Infinity;
    let first = change.tick;
    if (change.seq >= 0) {
      const old = list.findIndex((c) => c.seq === change.seq);
      if (old >= 0) {
        const prev = list[old] as InputChange;
        if (prev.tick === change.tick && prev.gas === change.gas && prev.n === change.n) return Infinity;
        if (prev.tick < first) first = prev.tick;
        list.splice(old, 1);
      }
    }
    // Sorted by tick, then by the order number of the server. A predicted
    // change has no order number yet and goes after the confirmed ones.
    let i = list.length;
    while (i > 0 && after(list[i - 1] as InputChange, change)) i--;
    list.splice(i, 0, { ...change });
    return first;
  }

  gasAt(car: number, tick: number): boolean {
    const list = this.lists[car];
    if (!list) return false;
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i] as InputChange;
      if (c.tick <= tick) return c.gas;
    }
    return false;
  }

  gasVector(tick: number): boolean[] {
    const out: boolean[] = [];
    for (let car = 0; car < this.cars; car++) out.push(this.gasAt(car, tick));
    return out;
  }

  /** Tick of the last change of a car, or -Infinity. */
  lastTick(car: number): number {
    const list = this.lists[car];
    const last = list?.[list.length - 1];
    return last ? last.tick : -Infinity;
  }

  /** Remove all changes. */
  clear(): void {
    for (const list of this.lists) list.length = 0;
  }

  /**
   * Remove changes that are no longer needed before tick. The last change
   * before tick stays, because it gives the gas at tick.
   */
  prune(tick: number): void {
    for (const list of this.lists) {
      let keepFrom = 0;
      for (let i = 0; i < list.length; i++) {
        if ((list[i] as InputChange).tick <= tick) keepFrom = i;
        else break;
      }
      if (keepFrom > 0) list.splice(0, keepFrom);
    }
  }

  /** All changes that matter from tick on, including the gas at tick. */
  from(tick: number): InputChange[] {
    const out: InputChange[] = [];
    for (const list of this.lists) {
      let start = 0;
      for (let i = 0; i < list.length; i++) {
        if ((list[i] as InputChange).tick <= tick) start = i;
        else break;
      }
      for (let i = start; i < list.length; i++) out.push({ ...(list[i] as InputChange) });
    }
    return out;
  }
}

/** True when change a comes after change b. */
function after(a: InputChange, b: InputChange): boolean {
  if (a.tick !== b.tick) return a.tick > b.tick;
  return (a.n ?? Infinity) > (b.n ?? Infinity);
}
