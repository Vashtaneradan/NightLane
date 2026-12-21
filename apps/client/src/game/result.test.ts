import { describe, expect, it } from 'vitest';
import { TICK_RATE, type ResultRow } from '@nightlane/shared';
import { buildResult, crashText, formatClock, formatRaceTime } from './result.ts';

function row(player: string, place: number, total: number, best: number, crashes = 0): ResultRow {
  return {
    player,
    name: player.toUpperCase(),
    color: 0,
    place,
    totalTicks: Math.round(total * TICK_RATE),
    bestLapTicks: Math.round(best * TICK_RATE),
    crashes,
  };
}

describe('formatClock', () => {
  it('shows seconds with a comma below one minute', () => {
    expect(formatClock(4.04)).toBe('4,04');
    expect(formatClock(12.6)).toBe('12,60');
  });

  it('shows minutes from one minute on', () => {
    expect(formatClock(64.37)).toBe('1:04,37');
    expect(formatClock(125.4)).toBe('2:05,40');
  });

  it('rounds up to the next minute', () => {
    expect(formatClock(59.999)).toBe('1:00,00');
  });
});

describe('formatRaceTime', () => {
  it('keeps the unit on the line of the number', () => {
    expect(formatRaceTime(15.54)).toBe('15,54\u00a0s');
    expect(formatRaceTime(15.54)).not.toContain(' ');
  });

  it('has no unit from one minute on', () => {
    expect(formatRaceTime(64.37)).toBe('1:04,37');
    expect(formatRaceTime(59.999)).toBe('1:00,00');
  });
});

describe('crashText', () => {
  it('uses the singular for one', () => {
    expect(crashText(0)).toBe('0 Abflüge');
    expect(crashText(1)).toBe('1 Abflug');
    expect(crashText(3)).toBe('3 Abflüge');
  });
});

describe('buildResult', () => {
  const rows = [
    row('cem', 1, 64.37, 12.61),
    row('andrea', 2, 65.21, 12.74, 1),
    row('max', 3, 67.02, 12.48, 3),
    row('finn', 0, 0, 13.85, 6),
  ];

  it('takes the winner out of the list', () => {
    const board = buildResult(rows, 'andrea');
    expect(board.winner?.player).toBe('cem');
    expect(board.winner?.time).toBe('1:04,37');
    expect(board.winner?.gap).toBe('');
    expect(board.others.map((l) => l.player)).toEqual(['andrea', 'max', 'finn']);
  });

  it('shows the time behind the winner', () => {
    const board = buildResult(rows, null);
    expect(board.others.map((l) => l.gap)).toEqual(['+0,84', '+2,65', '']);
  });

  it('marks the fastest lap, also when it is not the winner', () => {
    const board = buildResult(rows, null);
    expect(board.winner?.fastest).toBe(false);
    expect(board.others.filter((l) => l.fastest).map((l) => l.player)).toEqual(['max']);
  });

  it('marks this device', () => {
    const board = buildResult(rows, 'andrea');
    expect(board.others.filter((l) => l.me).map((l) => l.player)).toEqual(['andrea']);
  });

  it('shows a car that did not finish without time and place', () => {
    const finn = buildResult(rows, null).others[2];
    expect(finn?.finished).toBe(false);
    expect(finn?.place).toBe(0);
    expect(finn?.time).toBe('');
    expect(finn?.bestLap).toBe('13,85');
    expect(finn?.crashes).toBe('6 Abflüge');
  });

  it('has no winner when no car finished', () => {
    const board = buildResult([row('a', 0, 0, 0), row('b', 0, 0, 5.2)], null);
    expect(board.winner).toBeNull();
    expect(board.others).toHaveLength(2);
    expect(board.others[0]?.bestLap).toBe('–');
    expect(board.others[0]?.fastest).toBe(false);
    expect(board.others[1]?.fastest).toBe(true);
  });
});
