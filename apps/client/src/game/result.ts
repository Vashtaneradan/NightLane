import { TICK_RATE, type ResultRow } from '@nightlane/shared';

/** No-break space: a time and its unit stay on one line. */
const NBSP = '\u00a0';

/**
 * Length of the lane in the result, in seconds behind the winner. If all cars
 * are closer than this, they stand near the finish line. A larger spread
 * makes the lane longer, so that the last car still stands on its lane.
 */
export const LANE_SECONDS = 12;

/** Seconds as "12,34", from one minute on as "1:04,37". */
export function formatClock(seconds: number): string {
  const cs = Math.round(Math.max(0, seconds) * 100);
  const min = Math.floor(cs / 6000);
  const sec = Math.floor((cs % 6000) / 100);
  const frac = String(cs % 100).padStart(2, '0');
  return min > 0 ? `${min}:${String(sec).padStart(2, '0')},${frac}` : `${sec},${frac}`;
}

/** Time of the whole race: "15,54 s" below one minute, else "1:04,37". */
export function formatRaceTime(seconds: number): string {
  return seconds < 59.995 ? `${formatClock(seconds)}${NBSP}s` : formatClock(seconds);
}

/** One line of the result, ready to show. */
export interface ResultLine {
  player: string;
  name: string;
  color: number;
  /** 1 = winner. 0 = did not finish. */
  place: number;
  finished: boolean;
  /** Time of the race for the winner ("1:04,37"), the time behind the winner for the others ("+0,84"). */
  time: string;
  /**
   * Place of the glider on its lane: 0 at the finish line, 1 at the start of
   * the lane. Null for a car that did not finish.
   */
  lane: number | null;
  /** The line of this device. */
  me: boolean;
}

/** A player in a line below the list. */
export interface ResultName {
  name: string;
  color: number;
}

/** A line below the lanes: a title, the players with the best value, and the value. */
export interface ResultAward {
  title: string;
  players: ResultName[];
  value: string;
  /** A good value, like the fastest lap. It shows green. */
  good: boolean;
}

export interface ResultBoard {
  /** All lines, in the order of the server (finished cars by time, then the others). */
  lines: ResultLine[];
  /** At most three lines below the lanes. A line with no value above 0 does not show. */
  awards: ResultAward[];
}

export function crashText(n: number): string {
  return n === 1 ? '1 Abflug' : `${n} Abflüge`;
}

/** The rows with the lowest or highest value above 0, or null if no row has a value above 0. */
function top(
  rows: readonly ResultRow[],
  value: (r: ResultRow) => number,
  lowest: boolean,
): { rows: ResultRow[]; value: number } | null {
  const valid = rows.filter((r) => value(r) > 0);
  if (valid.length === 0) return null;
  const values = valid.map(value);
  const best = lowest ? Math.min(...values) : Math.max(...values);
  return { rows: valid.filter((r) => value(r) === best), value: best };
}

/** Lines of the result screen from the rows of the server. */
export function buildResult(rows: readonly ResultRow[], you: string | null): ResultBoard {
  const first = rows.find((r) => r.place === 1 && r.totalTicks > 0) ?? null;
  const finished = (r: ResultRow) => r.place > 0 && r.totalTicks > 0;
  const behind = (r: ResultRow) => (first ? (r.totalTicks - first.totalTicks) / TICK_RATE : 0);
  const spread = Math.max(LANE_SECONDS, ...rows.filter(finished).map(behind));

  const lines = rows.map((r): ResultLine => {
    const done = finished(r);
    const gap = done ? Math.max(0, behind(r)) : 0;
    return {
      player: r.player,
      name: r.name,
      color: r.color,
      place: done ? r.place : 0,
      finished: done,
      time: !done ? '' : r === first ? formatRaceTime(r.totalTicks / TICK_RATE) : `+${formatClock(gap)}`,
      lane: done ? gap / spread : null,
      me: r.player === you,
    };
  });

  const awards: ResultAward[] = [];
  const add = (title: string, best: ReturnType<typeof top>, value: (n: number) => string, good = false) => {
    if (best) awards.push({ title, players: best.rows.map((r) => ({ name: r.name, color: r.color })), value: value(best.value), good });
  };
  add('Schnellste Runde', top(rows, (r) => r.bestLapTicks, true), (t) => formatClock(t / TICK_RATE), true);
  // Old servers send no presses: then this line does not show.
  add('Nervöser Finger', top(rows, (r) => r.presses, false), (n) => `${n}× Gas`);
  add('Crasher', top(rows, (r) => r.crashes, false), crashText);
  return { lines, awards };
}
