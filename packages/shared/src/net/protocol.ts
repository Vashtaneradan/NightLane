/**
 * Messages between the clients and the room on the server (KONZEPT.md, section 3.6).
 * All messages are JSON objects with a type field t.
 */
import type { Rotation, Template, TileRect } from '../layout/layout.ts';
import type { Difficulty } from '../track/difficulty.ts';
import type { TrackElements } from '../track/elements.ts';
import type { GliderStats } from '../sim/gliders.ts';
import type { PhysicsParams } from '../sim/params.ts';
import type { WorldState } from '../sim/world.ts';
import type { TrackDef } from '../track/track.ts';
import type { LevelReading, LobbyLevel } from './level.ts';
import type { RaceTiming } from './raceClock.ts';
import type { Standing } from './series.ts';

/** Ticks that the server waits for late inputs: 12 ticks = 100 ms (KONZEPT.md, section 3.4). */
export const TOLERANCE_TICKS = 12;
/** Inputs that are more ticks ahead of the server are moved back. */
export const MAX_FUTURE_TICKS = 60;
/** Time from the start command to the start of the race, in ms. */
export const COUNTDOWN_MS = 3000;
/** The same with a player who drives for the first time. This player reads how to drive in the countdown. */
export const FIRST_COUNTDOWN_MS = 5000;
/** Numbers of laps that the host can choose from: a short, a medium and a long race (KONZEPT.md, section 8.5). */
export const LAP_CHOICES = [3, 5, 8] as const;
export type LapChoice = (typeof LAP_CHOICES)[number];
/** Laps of a race in a new room. */
export const DEFAULT_LAPS: LapChoice = 5;
/** The server sends the hash of its state every this many ticks. */
export const HASH_INTERVAL_TICKS = 30;
/** After the first car finishes, the others have at least this much time, in ms. */
export const FINISH_GRACE_MS = 20000;
/** In a long race the cars are farther apart. So the others have this much time for each lap, in ms. */
export const FINISH_GRACE_LAP_MS = 4000;
/**
 * A pause stops the race this many ticks (300 ms) after the server started it.
 * So the message is on all devices before that tick, and no glider jumps back.
 */
export const PAUSE_LEAD_TICKS = 36;
/** Without a message for this time, in ms, a device counts as gone. Each device sends a ping every second. */
export const SILENCE_MS = 3500;
/** Longest pause, in ms. After it, the race goes on without the devices that are still gone. */
export const PAUSE_LIMIT_MS = 30000;
/** Longest name of a player. */
export const MAX_NAME_LENGTH = 16;
/** Number of gliders to choose from (KONZEPT.md, section 8.8). The client has their shapes. */
export const VEHICLE_COUNT = 11;

/** True for a valid glider number, 0 to VEHICLE_COUNT - 1. */
export function isVehicle(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < VEHICLE_COUNT;
}

/** True for a number of laps that the host can choose. */
export function isLapChoice(n: unknown): n is LapChoice {
  return LAP_CHOICES.some((laps) => laps === n);
}

/** Time for the others after the first car finishes a race with this many laps, in ms. */
export function finishGraceMs(laps: number): number {
  return Math.max(FINISH_GRACE_MS, laps * FINISH_GRACE_LAP_MS);
}

export type Phase = 'lobby' | 'race' | 'result';

/** Gas on or off for one car from a tick on. */
export interface InputChange {
  /** Car index = lane index in the race. */
  car: number;
  /** The input counts from this tick on: for the step from tick to tick + 1. */
  tick: number;
  gas: boolean;
  /** Number from the sending device, so it knows its own input again. */
  seq: number;
  /**
   * Order number from the server. It puts two changes of one car at the same
   * tick into the same order on all devices. Not set while the input is only
   * predicted on the own device.
   */
  n?: number | undefined;
}

export interface PlayerInfo {
  id: string;
  name: string;
  /** Player color index, 0 to 5. */
  color: number;
  /** Chosen glider, 0 to VEHICLE_COUNT - 1. Without a choice, the server sends the color index. */
  vehicle: number;
  connected: boolean;
  host: boolean;
  /** Chosen tile, or null when the device has not chosen one yet. */
  tile: number | null;
  /**
   * Place of the device in the line from west to east, from 0. Devices with a
   * chosen tile come first, the others follow in the order of the join.
   * null when the device is not connected.
   */
  position: number | null;
  rotation: Rotation;
  widthPx: number;
  heightPx: number;
  mmPerPx: number;
  /** Frame of the device around its display, in mm (KONZEPT.md, section 6.4). */
  bezelMm?: number | undefined;
  /** Part of the screen that the browser bars use, in mm. */
  chromeMm?: number | undefined;
}

/** The timing of the race changes with each pause. The rest stays the same for the whole race. */
export interface RaceSetup extends RaceTiming {
  raceId: number;
  track: TrackDef;
  params: PhysicsParams;
  /** Player id for each car. Car i drives on lane i. */
  cars: string[];
  /** Area of each device in world mm, with the player id and the size of a CSS pixel in mm. */
  tiles: (TileRect & { player: string; mmPerPx: number })[];
  laps: number;
  /** Properties of the glider of each car (KONZEPT.md, section 8.9). */
  gliders: GliderStats[];
  /** Only in a Grand Prix: which race this is. */
  grandPrix?: GrandPrixRace | undefined;
}

/** Place of a race in a Grand Prix (KONZEPT.md, section 4.5). */
export interface GrandPrixRace {
  /** Number of the race, from 1. */
  race: number;
  /** Number of races of the Grand Prix. */
  races: number;
}

/** Overall ranking after a race, for the result (KONZEPT.md, section 4.5). */
export interface SeriesResult {
  /** Not set for single races one after the other. They go on until the host goes back to the lobby. */
  grandPrix?: GrandPrixRace | undefined;
  /** Track of each race so far. */
  tracks: TrackChoice[];
  /** The players of the last race, from the first to the last of the overall ranking. */
  standings: Standing[];
}

export interface RacePause extends RaceTiming {
  /** Player ids of the devices that are gone. */
  missing: string[];
  /** Server time of the end of the pause at the latest, in ms. */
  until: number;
}

export interface LobbyPlan {
  ok: boolean;
  reason: string;
  /** Track of the race, if it can start. */
  track: TrackDef | null;
  /** Area of each device in the line, with the player id, for the preview. */
  tiles: (TileRect & { player: string })[];
  /** Player ids of the devices without an edge link to the others, in a free layout. */
  loose?: string[] | undefined;
  /** Chosen track and number of tracks that fit. */
  variant: number;
  variants: number;
  /** All tracks that fit, in the order of variant, for the track strip of the host. */
  choices: TrackChoice[];
  /** Tracks of the Grand Prix that runs, else of the next one, as indexes of choices (KONZEPT.md, section 4.5). */
  grandPrix: number[];
}

/** One of the tracks that fit, only with what the track strip shows. */
export interface TrackChoice {
  /** Points of the small picture (trackPicture). */
  picture: number[];
  difficulty: Difficulty;
}

/** An edge link between two devices: the two players and the edge of each screen. */
export interface LobbyLink {
  /** Number of the link in the room, from 1. A new link has a higher number. */
  id: number;
  a: string;
  edgeA: Rotation;
  b: string;
  edgeB: Rotation;
}

export interface ResultRow {
  player: string;
  name: string;
  color: number;
  /** 1 = winner. 0 = did not finish. */
  place: number;
  /** Ticks from the start to the finish, 0 = did not finish. */
  totalTicks: number;
  bestLapTicks: number;
  crashes: number;
  /** Presses of the gas before the finish, from the countdown on. */
  presses: number;
}

export type ClientMessage =
  | {
      t: 'join';
      name: string;
      token?: string | undefined;
      vehicle?: number | undefined;
      /** This device did not drive a race to its end yet. */
      firstRace?: boolean | undefined;
    }
  | { t: 'ping'; c: number }
  | {
      t: 'tile';
      tile: number | null;
      rotation: Rotation;
      widthPx: number;
      heightPx: number;
      mmPerPx: number;
      bezelMm?: number | undefined;
      chromeMm?: number | undefined;
    }
  /**
   * Switch the connect mode on or off (KONZEPT.md, section 6.5). reset removes
   * all edge links.
   */
  | { t: 'connect'; on: boolean; reset?: boolean | undefined }
  /**
   * A tap on the edge of the screen in the connect mode, in CSS pixels of the
   * viewport when the device sent its size, at the server time at.
   */
  | { t: 'edgeTap'; edge: Rotation; x: number; y: number; at: number }
  /** Host: show the next track that fits, with back the track before, or with to this one of the choices. */
  | { t: 'track'; back?: boolean | undefined; to?: number | undefined }
  /** Host: switch track elements on or off (KONZEPT.md, section 7.5). */
  | { t: 'elements'; elements: Partial<TrackElements> }
  /** Host: number of laps of the next races, one of LAP_CHOICES. */
  | { t: 'laps'; laps: number }
  /** New name of this player, in the lobby. */
  | { t: 'name'; name: string }
  /** New glider of this player, in the lobby. */
  | { t: 'vehicle'; vehicle: number }
  /**
   * Volume matching (KONZEPT.md, section 8.10): this device measures with
   * its microphone, the others play a tone. add: fill in the devices that
   * the round has not measured yet (this device measured the round before
   * not), else a new round.
   */
  | { t: 'levelStart'; add?: boolean | undefined }
  /** The measuring device sends the levels of a pass. */
  | { t: 'levelResult'; pass: number; noise: number; levels: LevelReading[] }
  /** The measuring device stops a pass, for example without a microphone. */
  | { t: 'levelCancel'; pass: number; reason?: string | undefined }
  /** This device plays as loud as it can (on), or not (off). */
  | { t: 'levelMax'; on: boolean }
  /**
   * Host: start a race. From the lobby: a Grand Prix or a single race. From
   * the result: the next race of the Grand Prix. After its last race, or after
   * a single race: a new Grand Prix, or one more single race.
   */
  | { t: 'start'; grandPrix?: boolean | undefined }
  | { t: 'lobby' }
  | { t: 'input'; seq: number; tick: number; gas: boolean }
  /** This device shows another app or is locked (on), or shows the game again (off). */
  | { t: 'away'; on: boolean }
  /** End the pause now, without the devices that are gone. */
  | { t: 'goOn' }
  | { t: 'resync' };

export type ServerMessage =
  | { t: 'welcome'; you: string; token: string; room: string }
  | { t: 'pong'; c: number; s: number }
  | {
      t: 'lobby';
      phase: Phase;
      template: Template;
      /** True while the players connect their devices (KONZEPT.md, section 6.5). */
      connecting?: boolean | undefined;
      /** Edge links between the devices, by player id. */
      links?: LobbyLink[] | undefined;
      /** Track elements that the host switched on. */
      elements: TrackElements;
      /** Number of laps that the host chose. After a race, the laps of this race. */
      laps: number;
      players: PlayerInfo[];
      /** Can the host start, and if not, why. With the track for the preview. */
      plan: LobbyPlan;
      /** Volume matching of the devices, after the first measurement (KONZEPT.md, section 8.10). */
      level?: LobbyLevel | undefined;
    }
  | ({ t: 'race' } & RaceSetup)
  /** The race stops: the players in missing are gone. Without them, the race goes on at the server time until. */
  | ({ t: 'pause' } & RacePause)
  /** The race goes on after a countdown. */
  | ({ t: 'resume' } & RaceTiming)
  | ({ t: 'input' } & InputChange)
  | { t: 'hash'; tick: number; hash: string }
  | { t: 'state'; state: WorldState; inputs: InputChange[] }
  /** The race is over. endedAt is the server time of its end, in ms, so all devices can start an effect together. */
  | { t: 'result'; raceId: number; endedAt: number; rows: ResultRow[]; series: SeriesResult }
  | { t: 'error'; message: string };

export function encode(msg: ClientMessage | ServerMessage): string {
  return JSON.stringify(msg);
}

/** Parse a message. Returns null for text that is not an object with a type. */
export function decode<T extends { t: string }>(text: string): T | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === 'object' && value !== null && typeof (value as { t?: unknown }).t === 'string') return value as T;
  } catch {
    // Not JSON.
  }
  return null;
}
