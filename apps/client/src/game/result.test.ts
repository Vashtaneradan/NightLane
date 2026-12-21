import { describe, expect, it } from 'vitest';
import { TICK_RATE, type ResultRow } from '@nightlane/shared';
import { buildResult, formatClock, formatRaceTime, LANE_SECONDS } from './result.ts';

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

  it('names the fastest lap, also when it is not from the winner', () => {
    expect(buildResult(rows, null).fastest).toEqual({ players: [{ name: 'MAX', color: 0 }], time: '12,48' });
  });

  it('names the most crashes, also for a car that did not finish', () => {
    expect(buildResult(rows, null).crashes).toEqual({ players: [{ name: 'FINN', color: 0 }], count: 6 });
  });

  it('names all players with the same value', () => {
    const board = buildResult([row('a', 1, 60, 12, 2), row('b', 2, 61, 12, 2)], null);
    expect(board.fastest?.players.map((p) => p.name)).toEqual(['A', 'B']);
    expect(board.crashes?.players.map((p) => p.name)).toEqual(['A', 'B']);
  });

  it('has no lines below the list without a full lap and without a crash', () => {
    const board = buildResult([row('a', 0, 0, 0), row('b', 0, 0, 0)], null);
    expect(board.lines.every((l) => !l.finished)).toBe(true);
    expect(board.fastest).toBeNull();
    expect(board.crashes).toBeNull();
  });
});
