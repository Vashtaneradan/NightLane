import { DEFAULT_PARAMS, GLIDER_STATS, type GliderStats, type PhysicsParams } from '@nightlane/shared';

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

const GLIDER_KEY = 'nightlane.m0.gliders';

/** Tuned glider properties from the debug panel (KONZEPT.md, section 8.9), with the switch. */
export interface GliderTuning {
  on: boolean;
  /** Properties of each glider, in the order of GLIDER_STATS. */
  stats: GliderStats[];
}

export function defaultGliders(): GliderTuning {
  return { on: true, stats: GLIDER_STATS.map((g) => ({ ...g })) };
}

export function loadGliders(): GliderTuning {
  const out = defaultGliders();
  try {
    const raw = localStorage.getItem(GLIDER_KEY);
    if (!raw) return out;
    const stored = JSON.parse(raw) as Partial<GliderTuning>;
    if (typeof stored.on === 'boolean') out.on = stored.on;
    out.stats.forEach((g, i) => {
      const s = stored.stats?.[i];
      if (!s) return;
      for (const key of GLIDER_KEYS) {
        const v = s[key];
        if (typeof v === 'number' && Number.isFinite(v)) g[key] = v;
      }
    });
  } catch {
    // Not valid: the defaults.
  }
  return out;
}

export function saveGliders(tuning: GliderTuning): void {
  try {
    localStorage.setItem(GLIDER_KEY, JSON.stringify(tuning));
  } catch {
    // See saveParams.
  }
}

export function clearGliders(): void {
  try {
    localStorage.removeItem(GLIDER_KEY);
  } catch {
    // See saveParams.
  }
}

export const GLIDER_KEYS = ['weight', 'maxSpeed', 'grip', 'shield'] as const;

/** Sliders for the glider properties in the debug panel. */
export const GLIDER_INFO: Record<(typeof GLIDER_KEYS)[number], { label: string; min: number; max: number; step: number }> = {
  weight: { label: 'Gewicht (Shuriken 100)', min: 50, max: 200, step: 1 },
  maxSpeed: { label: 'Höchstgeschw. (mm/s)', min: 200, max: 500, step: 2 },
  grip: { label: 'Haftgrenze (mm/s²)', min: 800, max: 2000, step: 4 },
  shield: { label: 'Schild (Punkte)', min: 0, max: 6, step: 1 },
};
