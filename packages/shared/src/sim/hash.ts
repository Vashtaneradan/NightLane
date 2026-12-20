import type { GliderStats } from './gliders.ts';
import { DEFAULT_PARAMS, type PhysicsParams } from './params.ts';
import type { WorldState } from './world.ts';

/**
 * 32-bit FNV-1a hash over the exact bytes of the world state.
 * Two engines with the same state give the same hash (KONZEPT.md, section 3.4).
 *
 * With params, the physics values are part of the hash too. Two devices with
 * different values then give different hashes, also when their states are
 * still equal. The same for the gliders: their properties, or null when the
 * properties are off.
 */
export function hashWorld(state: WorldState, params?: PhysicsParams, gliders?: readonly GliderStats[] | null): string {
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
  if (params) {
    for (const key of PARAM_KEYS) addNumber(params[key]);
  }
  if (gliders !== undefined) {
    addNumber(gliders ? gliders.length : -1);
    for (const g of gliders ?? []) {
      addNumber(g.weight);
      addNumber(g.maxSpeed);
      addNumber(g.grip);
      addNumber(g.shield);
    }
  }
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
    addNumber(c.shield);
    addNumber(c.damaged ? 1 : 0);
    addNumber(c.cleanLaps);
  }
  return h.toString(16).padStart(8, '0');
}

/** Order of the physics values in the hash. The key order of an object literal is fixed by the language. */
const PARAM_KEYS = Object.keys(DEFAULT_PARAMS) as (keyof PhysicsParams)[];
