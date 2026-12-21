/**
 * Clock of a race (KONZEPT.md, section 3.7): the tick for a server time.
 *
 * All devices and the server use the same rule, so all of them stand still and
 * start again at the same tick. A race stands two times: in the countdown
 * before the start, and in a pause with its own countdown.
 *
 * This file does not read a clock. The caller gives all times in ms.
 */
import { TICK_RATE } from '../sim/params.ts';

export interface RaceTiming {
  /** Server time of tick 0, in ms. A pause moves it to a later time. */
  startAt: number;
  /** The race stands at this tick until its server time. 0 before the start, else the tick of the last pause. */
  from: number;
  /** Tick where the race stops for a pause, or null. */
  stopAt: number | null;
}

/** Tick with fraction, without the ticks where the race stands. Negative before the start. */
function rawTick(t: RaceTiming, now: number): number {
  return ((now - t.startAt) * TICK_RATE) / 1000;
}

/** Tick with fraction at a server time. It never goes back, except when a pause stops the race at an earlier tick. */
export function raceTick(t: RaceTiming, now: number): number {
  const tick = Math.max(t.from, rawTick(t, now));
  return t.stopAt === null ? tick : Math.min(t.stopAt, tick);
}

/** True while the race does not move: in a countdown and in a pause. */
export function raceStands(t: RaceTiming, now: number): boolean {
  const raw = rawTick(t, now);
  return raw < t.from || (t.stopAt !== null && raw >= t.stopAt);
}

/** Seconds until the race starts to move. 0 while it runs and in a pause without an end. */
export function raceCountdown(t: RaceTiming, now: number): number {
  return t.stopAt === null ? Math.max(0, (t.from - rawTick(t, now)) / TICK_RATE) : 0;
}

/** Timing of a race that stops at tick stopAt. */
export function pauseTiming(t: RaceTiming, stopAt: number): RaceTiming {
  return { ...t, stopAt: Math.max(t.from, stopAt) };
}

/** Timing of a race that goes on at server time at, from the tick where the pause stopped it. */
export function resumeTiming(t: RaceTiming, at: number): RaceTiming {
  const from = t.stopAt ?? t.from;
  return { startAt: at - (from * 1000) / TICK_RATE, from, stopAt: null };
}
