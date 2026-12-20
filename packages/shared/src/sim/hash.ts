import type { WorldState } from './world.ts';

/**
 * 32-bit FNV-1a hash over the exact bytes of the world state.
 * Two engines with the same state give the same hash (KONZEPT.md, section 3.4).
 */
export function hashWorld(state: WorldState): string {
  const view = new DataView(new ArrayBuffer(8));
  let h = 0x811c9dc5;
  const addNumber = (n: number): void => {
    view.setFloat64(0, n);
    for (let i = 0; i < 8; i++) {
      h ^= view.getUint8(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  addNumber(state.tick);
  for (const c of state.cars) {
    addNumber(c.lane);
    addNumber(c.s);
    addNumber(c.v);
    addNumber(c.slip);
    addNumber(c.load);
    addNumber(c.gas ? 1 : 0);
    addNumber(c.laps);
    addNumber(c.lapStartTick);
    addNumber(c.lastLapTicks);
    addNumber(c.bestLapTicks);
    addNumber(c.crashes);
    addNumber(c.lapCrashes);
    addNumber(c.assist);
    addNumber(c.crashTicksLeft);
    addNumber(c.crashS);
    addNumber(c.crashV);
  }
  return h.toString(16).padStart(8, '0');
}
