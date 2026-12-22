import { describe, expect, it } from 'vitest';
import { TICK_RATE, type ResultRow } from '@nightlane/shared';
import { buildResult, formatClock, formatRaceTime, LANE_SECONDS } from './result.ts';

function row(player: string, place: number, total: number, best: number, crashes = 0, presses = 0): ResultRow {
  return {
    player,
    name: player.toUpperCase(),
    color: 0,
    place,
    totalTicks: Math.round(total * TICK_RATE),
    bestLapTicks: Math.round(best * TICK_RATE),
    crashes,
    presses,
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

describe('buildResult', () => {
  const rows = [
    row('cem', 1, 64.37, 12.61),
    row('andrea', 2, 65.21, 12.74, 1),
    row('max', 3, 67.02, 12.48, 3),
    row('finn', 0, 0, 13.85, 6),
  ];

  it('shows the race time of the winner and the time behind the winner for the others', () => {
    const board = buildResult(rows, null);
    expect(board.lines.map((l) => l.time)).toEqual(['1:04,37', '+0,84', '+2,65', '']);
  });

  it('puts the winner at the finish line and the others behind it', () => {
    const lanes = buildResult(rows, null).lines.map((l) => l.lane);
    expect(lanes[0]).toBe(0);
    expect(lanes[1]).toBeCloseTo(0.84 / LANE_SECONDS);
    expect(lanes[2]).toBeCloseTo(2.65 / LANE_SECONDS);
    expect(lanes[3]).toBeNull();
  });

  it('makes the lane longer when a car is far behind', () => {
    const lanes = buildResult([row('a', 1, 60, 12), row('b', 2, 70, 13), row('c', 3, 90, 14)], null).lines.map(
      (l) => l.lane,
    );
    expect(lanes[1]).toBeCloseTo(10 / 30);
    expect(lanes[2]).toBe(1);
  });

  it('marks this device', () => {
    const board = buildResult(rows, 'andrea');
    expect(board.lines.filter((l) => l.me).map((l) => l.player)).toEqual(['andrea']);
  });

  it('shows a car that did not finish without time and place', () => {
    const finn = buildResult(rows, null).lines[3];
    expect(finn?.finished).toBe(false);
    expect(finn?.place).toBe(0);
    expect(finn?.time).toBe('');
  });

  it('names the fastest lap, the most presses of the gas and the most crashes', () => {
    const board = buildResult(
      [row('cem', 1, 64.37, 12.61, 0, 40), row('max', 2, 67.02, 12.48, 3, 95), row('finn', 0, 0, 13.85, 6, 12)],
      null,
    );
    expect(board.awards).toEqual([
      { title: 'Schnellste Runde', players: [{ name: 'MAX', color: 0 }], value: '12,48', good: true },
      { title: 'Nervöser Finger', players: [{ name: 'MAX', color: 0 }], value: '95× Gas', good: false },
      { title: 'Crasher', players: [{ name: 'FINN', color: 0 }], value: '6 Abflüge', good: false },
    ]);
  });

  it('names all players with the same value', () => {
    const board = buildResult([row('a', 1, 60, 12, 2, 7), row('b', 2, 61, 12, 2, 7)], null);
    expect(board.awards.map((a) => a.players.map((p) => p.name))).toEqual([
      ['A', 'B'],
      ['A', 'B'],
      ['A', 'B'],
    ]);
  });

  it('uses the singular for one crash', () => {
    const board = buildResult([row('a', 1, 60, 12, 1)], null);
    expect(board.awards.find((a) => a.title === 'Crasher')?.value).toBe('1 Abflug');
  });

  it('has no line below the list without a value above 0', () => {
    const board = buildResult([row('a', 0, 0, 0), row('b', 0, 0, 0)], null);
    expect(board.lines.every((l) => !l.finished)).toBe(true);
    expect(board.awards).toEqual([]);
  });

  it('has no line for the presses from a server that does not send them', () => {
    const old = { ...row('a', 1, 60, 12, 1) } as Partial<ResultRow>;
    delete old.presses;
    const board = buildResult([old as ResultRow], null);
    expect(board.awards.map((a) => a.title)).toEqual(['Schnellste Runde', 'Crasher']);
  });
});
