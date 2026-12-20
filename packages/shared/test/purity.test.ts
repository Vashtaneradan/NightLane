import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The simulation must give the same result on every engine (KONZEPT.md, 3.5).
 * This test checks the source code of the simulation for functions that are
 * not exactly specified by IEEE 754, and for other sources of randomness.
 */
const SRC = join(import.meta.dirname, '../src');

/** Files that are not part of the simulation. geometry.ts is for display only. */
const EXCLUDED = new Set(['index.ts', 'track/geometry.ts']);

const simFiles = (readdirSync(SRC, { recursive: true }) as string[])
  .map((f) => f.split('\\').join('/'))
  .filter((f) => f.endsWith('.ts') && !EXCLUDED.has(f))
  .map((f) => join(SRC, f));

const forbidden: [RegExp, string][] = [
  [/Math\.(sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|exp|expm1|log|log2|log10|log1p|pow|hypot|cbrt|random)\b/, 'inexact or random Math function'],
  [/\*\*/, 'exponent operator'],
  [/Date\.|performance\.now|new Date/, 'clock'],
  [/from '.*geometry(\.ts)?'/, 'import of the display geometry'],
];

describe('simulation source', () => {
  it('finds the simulation files', () => {
    expect(simFiles.length).toBeGreaterThanOrEqual(6);
  });

  for (const file of simFiles) {
    it(`${file.slice(SRC.length + 1)} uses only deterministic operations`, () => {
      const code = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      for (const [pattern, what] of forbidden) {
        expect(code, what).not.toMatch(pattern);
      }
    });
  }
});
