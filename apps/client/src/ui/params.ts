import { DEFAULT_PARAMS, type PhysicsParams } from '@nightlane/shared';

const KEY = 'nightlane.m0.params';

/** Tuned values from the debug panel stay in localStorage on this device. */
export function loadParams(): PhysicsParams {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_PARAMS };
    const stored = JSON.parse(raw) as Partial<PhysicsParams>;
    const out: PhysicsParams = { ...DEFAULT_PARAMS };
    for (const key of Object.keys(out) as (keyof PhysicsParams)[]) {
      const v = stored[key];
      if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
    }
    return out;
  } catch {
    return { ...DEFAULT_PARAMS };
  }
}

export function saveParams(params: PhysicsParams): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(params));
  } catch {
    // Private mode or full storage: the values are only lost on reload.
  }
}

export function clearParams(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // See saveParams.
  }
}
