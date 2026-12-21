/**
 * Volume matching of the devices (KONZEPT.md, section 8.10).
 *
 * One device is the microphone. A person holds it above the middle of the
 * devices, and each other device plays a short test tone, one after the
 * other. The microphone measures the level of each tone. Then each device
 * shows if its volume must go up or down, so that all devices are equally
 * loud.
 *
 * A device cannot measure its own speaker. Thus a second pass with another
 * device as the microphone can fill in the first microphone. The devices
 * that both passes measured give the difference between the two
 * microphones.
 *
 * All levels are in dB of the microphone signal (0 dB = full scale), in the
 * band of the test tone. This file has no Web Audio: the client measures,
 * the server keeps the passes, and this file merges them.
 */

/** Time from the start of a pass to the first tone, in ms. The microphone measures the noise of the room in it. */
export const LEVEL_LEAD_MS = 2000;
/** Length of one test tone, in ms. */
export const LEVEL_TONE_MS = 1000;
/** Time from the start of one tone to the start of the next, in ms. */
export const LEVEL_SLOT_MS = 1500;
/** Time after the last tone that the server waits for the result, in ms. After it, a new pass can start. */
export const LEVEL_RESULT_WAIT_MS = 8000;
/** A device is fine when its level is at most this far from the target, in dB. */
export const LEVEL_TOLERANCE_DB = 2;
/** About one press of a volume button on a phone, in dB. Only for the text "about N presses". */
export const LEVEL_DB_PER_STEP = 3;
/**
 * Lowest target, in dB at the microphone: well audible in a quiet room.
 * A first value, to check on real devices: a phone microphone shows
 * 94 dB SPL as about -26 to -38 dB, so this is about 55 to 65 dB SPL. The
 * view shows the target and the noise in dB, for this check.
 */
export const LEVEL_MIN_DB = -65;
/** Highest target, in dB at the microphone: not too loud (about 75 to 85 dB SPL). Also a first value. */
export const LEVEL_MAX_DB = -45;
/** The target is at least this far above the noise of the room, in dB, so that the game is well audible also in a loud room. */
export const LEVEL_ABOVE_NOISE_DB = 20;
/** Lowest and highest level that a device can report, in dB. */
export const LEVEL_FLOOR_DB = -160;
export const LEVEL_CEIL_DB = 10;

export type LevelStatus = 'measuring' | 'done' | 'failed';

/** Tone of one device in a pass: player id and server time of the start, in ms. */
export interface LevelSlot {
  player: string;
  at: number;
}

/** Level of one device in a pass, in dB. null: the microphone did not hear the tone. */
export interface LevelReading {
  player: string;
  db: number | null;
}

/** Result of one pass. */
export interface LevelPass {
  /** Player id of the device that measured. */
  mic: string;
  /** Noise of the room in the band of the tone, in dB. */
  noise: number;
  levels: LevelReading[];
}

/** What a device must do. */
export type LevelAdvice = 'ok' | 'up' | 'down' | 'unheard' | 'missing';

export interface LevelDevice {
  player: string;
  /** Level in dB of the first microphone. null: not heard or not measured. */
  db: number | null;
  /** Change to the target in dB: positive = louder. 0 when the level is not known. */
  change: number;
  advice: LevelAdvice;
  /** The person said that this device cannot play louder. */
  max: boolean;
}

/** Volume matching in the lobby message. */
export interface LobbyLevel {
  /** Number of the pass, from 1. A new pass has a higher number. */
  pass: number;
  status: LevelStatus;
  /** Player id of the device that measures in this pass. */
  mic: string;
  /** Tones of this pass in their order. */
  slots: LevelSlot[];
  /** Why the pass failed. Empty when it did not fail. */
  reason: string;
  /** Player ids of the devices that measured in this round, the first first. */
  mics: string[];
  /** Result of the round for each device of the line, in the order of the line. */
  devices: LevelDevice[];
  /** Target in dB of the first microphone. null before a result. */
  target: number | null;
  /** Noise of the room in dB of the first microphone. null before a result. */
  noise: number | null;
  /**
   * False when a pass had no heard device in common with the passes before:
   * then two microphones are compared as if they were the same. This is the
   * case with two devices.
   */
  exact: boolean;
}

/** Number of presses of a volume button for a change in dB, at least 1. */
export function levelSteps(changeDb: number): number {
  return Math.max(1, Math.round(Math.abs(changeDb) / LEVEL_DB_PER_STEP));
}

/** True for a level that a device can report: a finite number in range, or null. */
export function isLevelDb(v: unknown): v is number | null {
  return v === null || (typeof v === 'number' && Number.isFinite(v) && v >= LEVEL_FLOOR_DB && v <= LEVEL_CEIL_DB);
}

export interface MergedLevels {
  /** Level of each measured device in dB of the first microphone. null: measured, but never heard. */
  levels: Map<string, number | null>;
  /** Highest noise of the passes, in dB of the first microphone. */
  noise: number | null;
  exact: boolean;
}

/**
 * Merge the passes of a round. The first pass gives the scale. Each later
 * pass moves its levels by the median difference to the devices that the
 * passes before already heard. A device that several passes heard gets the
 * mean.
 */
export function mergeLevels(passes: readonly LevelPass[]): MergedLevels {
  const heard = new Map<string, number[]>();
  const unheard = new Set<string>();
  let noise: number | null = null;
  let exact = true;
  passes.forEach((pass, k) => {
    let offset = 0;
    if (k > 0) {
      const diffs: number[] = [];
      for (const r of pass.levels) {
        const known = heard.get(r.player);
        if (r.db !== null && known) diffs.push(mean(known) - r.db);
      }
      if (diffs.length > 0) offset = median(diffs);
      else exact = false;
    }
    for (const r of pass.levels) {
      if (r.db === null) {
        unheard.add(r.player);
        continue;
      }
      const list = heard.get(r.player) ?? [];
      list.push(r.db + offset);
      heard.set(r.player, list);
    }
    const n = pass.noise + offset;
    if (Number.isFinite(n) && (noise === null || n > noise)) noise = n;
  });
  const levels = new Map<string, number | null>();
  for (const p of unheard) levels.set(p, null);
  for (const [p, list] of heard) levels.set(p, mean(list));
  return { levels, noise, exact };
}

/**
 * Target level in dB: the mean of the heard devices, but at least well
 * audible (LEVEL_MIN_DB and LEVEL_ABOVE_NOISE_DB over the noise) and at most
 * LEVEL_MAX_DB. A device that cannot play louder sets the highest target.
 */
export function levelTarget(levels: readonly number[], noise: number | null, maxed: readonly number[] = []): number | null {
  if (levels.length === 0) return null;
  const low = Math.min(LEVEL_MAX_DB, Math.max(LEVEL_MIN_DB, noise === null ? -Infinity : noise + LEVEL_ABOVE_NOISE_DB));
  let target = Math.min(LEVEL_MAX_DB, Math.max(low, mean(levels)));
  if (maxed.length > 0) target = Math.min(target, ...maxed);
  return target;
}

/**
 * Result of a round for the devices of the line: the level of each device,
 * its change to the target and what it must do.
 */
export function levelResult(
  passes: readonly LevelPass[],
  players: readonly string[],
  maxed: readonly string[] = [],
): Pick<LobbyLevel, 'devices' | 'target' | 'noise' | 'exact'> {
  const merged = mergeLevels(passes);
  const known = players.filter((p) => typeof merged.levels.get(p) === 'number');
  const db = (p: string): number => merged.levels.get(p) as number;
  const target = levelTarget(
    known.map(db),
    merged.noise,
    known.filter((p) => maxed.includes(p)).map(db),
  );
  const devices = players.map((player): LevelDevice => {
    const max = maxed.includes(player);
    const level = merged.levels.get(player);
    if (level === undefined) return { player, db: null, change: 0, advice: 'missing', max };
    if (level === null || target === null) return { player, db: null, change: 0, advice: 'unheard', max };
    const change = Math.round((target - level) * 2) / 2;
    const advice = change > LEVEL_TOLERANCE_DB ? 'up' : change < -LEVEL_TOLERANCE_DB ? 'down' : 'ok';
    return { player, db: Math.round(level * 10) / 10, change, advice, max };
  });
  return { devices, target: target === null ? null : Math.round(target * 10) / 10, noise: merged.noise === null ? null : Math.round(merged.noise * 10) / 10, exact: merged.exact };
}

function mean(list: readonly number[]): number {
  let sum = 0;
  for (const v of list) sum += v;
  return sum / list.length;
}

function median(list: readonly number[]): number {
  const s = [...list].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}
