import { describe, expect, it } from 'vitest';
import { VEHICLE_COUNT } from '@nightlane/shared';
import { GLIDER_GROUPS, LANE_LINE_MM, VEHICLES, VEHICLE_ROLES, VEHICLE_UNIT, vehicle } from './vehicles.ts';

const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4, Z: 0 };

/** All points of a path, control points too. Fails on an unknown command. */
function points(d: string): { x: number; y: number }[] {
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+/g) ?? [];
  const out: { x: number; y: number }[] = [];
  let x = 0;
  let y = 0;
  let k = 0;
  while (k < tokens.length) {
    const cmd = tokens[k++] as string;
    const n = ARGS[cmd];
    if (n === undefined) throw new Error(`command ${cmd} is not allowed`);
    const args = tokens.slice(k, k + n).map(Number);
    if (args.length !== n || args.some((a) => Number.isNaN(a))) throw new Error(`bad arguments after ${cmd}`);
    k += n;
    if (cmd === 'H') x = args[0] as number;
    else if (cmd === 'V') y = args[0] as number;
    else {
      for (let j = 0; j < n; j += 2) {
        x = args[j] as number;
        y = args[j + 1] as number;
        out.push({ x, y });
      }
      continue;
    }
    out.push({ x, y });
  }
  return out;
}

describe('vehicles', () => {
  it('has eleven gliders with different ids and names', () => {
    expect(VEHICLES).toHaveLength(11);
    // The server checks the choice against this number.
    expect(VEHICLES).toHaveLength(VEHICLE_COUNT);
    expect(new Set(VEHICLES.map((v) => v.id)).size).toBe(11);
    expect(new Set(VEHICLES.map((v) => v.name)).size).toBe(11);
  });

  it('starts with the six default gliders', () => {
    expect(VEHICLES.slice(0, 6).map((v) => v.name)).toEqual(['Stiletto', 'Pollux', 'Nightjar', 'Redeye', 'Neptune', 'Shuriken']);
  });

  it('gives every glider the same footprint of about 10 × 5 mm', () => {
    for (const v of VEHICLES) {
      const all = [v.body, v.wing, v.panel, v.cockpit, v.engines].flatMap(points).concat(v.lights);
      expect(v.body.length, v.id).toBeGreaterThan(0);
      const xs = all.map((p) => p.x * VEHICLE_UNIT);
      const ys = all.map((p) => p.y * VEHICLE_UNIT);
      expect(Math.max(...xs), v.id).toBeLessThanOrEqual(5.7);
      expect(Math.min(...xs), v.id).toBeGreaterThanOrEqual(-5.3);
      expect(Math.max(...ys.map(Math.abs)), v.id).toBeLessThanOrEqual(2.7);
      // Long enough to read as a glider, not as a dot.
      expect(Math.max(...xs) - Math.min(...xs), v.id).toBeGreaterThanOrEqual(9.5);
    }
  });

  it('gives every glider a hull that is clearly wider than the line of its lane', () => {
    for (const v of VEHICLES) {
      const ys = points(v.body).map((p) => p.y * VEHICLE_UNIT);
      expect(Math.max(...ys) - Math.min(...ys), v.id).toBeGreaterThanOrEqual(1.5 * LANE_LINE_MM.own);
    }
  });

  it('uses only simple path commands', () => {
    for (const v of VEHICLES) {
      for (const d of [v.body, v.wing, v.panel, v.cockpit, v.line, v.engines]) {
        expect(() => points(d), v.id).not.toThrow();
      }
    }
  });

  it('puts every glider in exactly one group of the lobby choice', () => {
    const ids = GLIDER_GROUPS.flatMap((g) => g.ids);
    expect([...ids].sort()).toEqual(VEHICLES.map((v) => v.id).sort());
    expect(new Set(GLIDER_GROUPS.map((g) => g.label)).size).toBe(GLIDER_GROUPS.length);
    // Two rows of six buttons at most: 3 + 3, then 2 + 2 + 1.
    expect(GLIDER_GROUPS.map((g) => g.ids.length)).toEqual([3, 3, 2, 2, 1]);
  });

  it('has a role for every glider', () => {
    expect(VEHICLE_ROLES).toHaveLength(VEHICLES.length);
  });

  it('wraps the glider number around', () => {
    expect(vehicle(0)).toBe(VEHICLES[0]);
    expect(vehicle(11)).toBe(VEHICLES[0]);
    expect(vehicle(-1)).toBe(VEHICLES[10]);
  });
});
