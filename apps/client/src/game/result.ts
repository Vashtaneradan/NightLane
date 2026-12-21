import { TICK_RATE, type ResultRow } from '@nightlane/shared';

/** No-break space: a time and its unit stay on one line. */
const NBSP = '\u00a0';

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
  /** Time of the race, empty if the car did not finish. */
  time: string;
  /** Time behind the winner ("+0,84"), empty for the winner and for cars that did not finish. */
  gap: string;
  /** Best lap ("12,74"), or "–" without a full lap. */
  bestLap: string;
  /** The fastest lap of the race. Can be true for more than one line. */
  fastest: boolean;
  /** "1 Abflug", "3 Abflüge". */
  crashes: string;
  /** The line of this device. */
  me: boolean;
}

export interface ResultBoard {
  /** The winner, or null if no car finished. */
  winner: ResultLine | null;
  /** All other lines, in the order of the server (finished cars by time, then the others). */
  others: ResultLine[];
}

export function crashText(n: number): string {
  return n === 1 ? '1 Abflug' : `${n} Abflüge`;
}

/** Lines of the result screen from the rows of the server. */
export function buildResult(rows: readonly ResultRow[], you: string | null): ResultBoard {
  const first = rows.find((r) => r.place === 1 && r.totalTicks > 0) ?? null;
  const laps = rows.map((r) => r.bestLapTicks).filter((t) => t > 0);
  const fastestTicks = laps.length > 0 ? Math.min(...laps) : 0;
  const line = (r: ResultRow): ResultLine => {
    const finished = r.place > 0 && r.totalTicks > 0;
    const behind = finished && first && r !== first ? (r.totalTicks - first.totalTicks) / TICK_RATE : null;
    return {
      player: r.player,
      name: r.name,
      color: r.color,
      place: finished ? r.place : 0,
      finished,
      time: finished ? formatRaceTime(r.totalTicks / TICK_RATE) : '',
      gap: behind === null ? '' : `+${formatClock(behind)}`,
      bestLap: r.bestLapTicks > 0 ? formatClock(r.bestLapTicks / TICK_RATE) : '–',
      fastest: r.bestLapTicks > 0 && r.bestLapTicks === fastestTicks,
      crashes: crashText(r.crashes),
      me: r.player === you,
    };
  };
  return {
    winner: first ? line(first) : null,
    others: rows.filter((r) => r !== first).map(line),
  };
}
