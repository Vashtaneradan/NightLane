/**
 * Sound settings of this device (KONZEPT.md, section 8.6). They stay in
 * localStorage, so each phone keeps its own volume.
 */
import { COLLISION_STYLES, CRASH_STYLES, isCollisionStyle, isCrashStyle, type CollisionStyle, type CrashStyle } from './effects.ts';

export interface SoundSettings {
  /** All sound on or off. */
  enabled: boolean;
  /** Volume of all sounds, 0 to 1. */
  master: number;
  /** Volume of the drive and the slip sound of the own glider, 0 to 1. */
  drive: number;
  /** Volume of the effects in the race (crash, crossing, start lights, lap, finish), 0 to 1. */
  effects: number;
  /** Volume of the clicks in the menus and the lobby, 0 to 1. */
  ui: number;
  /** Variant of the crash sound. */
  crashStyle: CrashStyle;
  /** Variant of the collision sound in a lane crossing. */
  collisionStyle: CollisionStyle;
}

export const DEFAULT_SOUND: Readonly<SoundSettings> = Object.freeze({
  enabled: true,
  master: 0.8,
  drive: 0.8,
  effects: 0.8,
  ui: 0.6,
  crashStyle: CRASH_STYLES[0],
  collisionStyle: COLLISION_STYLES[0],
});

export const SOUND_KEY = 'nightlane.sound';

/** Reads stored settings. Missing or bad values get the default value. */
export function parseSoundSettings(raw: string | null): SoundSettings {
  const out: SoundSettings = { ...DEFAULT_SOUND };
  if (!raw) return out;
  let stored: unknown;
  try {
    stored = JSON.parse(raw);
  } catch {
    return out;
  }
  if (typeof stored !== 'object' || stored === null) return out;
  const s = stored as Record<string, unknown>;
  if (typeof s.enabled === 'boolean') out.enabled = s.enabled;
  for (const key of ['master', 'drive', 'effects', 'ui'] as const) {
    const v = s[key];
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = clamp01(v);
  }
  if (isCrashStyle(s.crashStyle)) out.crashStyle = s.crashStyle;
  if (isCollisionStyle(s.collisionStyle)) out.collisionStyle = s.collisionStyle;
  return out;
}

export function loadSoundSettings(): SoundSettings {
  try {
    return parseSoundSettings(localStorage.getItem(SOUND_KEY));
  } catch {
    // No localStorage (private mode or a sandboxed page).
    return { ...DEFAULT_SOUND };
  }
}

export function saveSoundSettings(settings: SoundSettings): void {
  try {
    localStorage.setItem(SOUND_KEY, JSON.stringify(settings));
  } catch {
    // Private mode or full storage: the values are only lost on reload.
  }
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
