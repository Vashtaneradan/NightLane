import { describe, expect, it } from 'vitest';
import { freeHeight } from './keyboard.ts';

describe('space above the keyboard', () => {
  it('expects the keyboard on a phone before it comes', () => {
    expect(freeHeight(800, 800, false, true)).toBeCloseTo(440);
    expect(freeHeight(400, 400, true, true)).toBeCloseTo(180);
  });

  it('uses the part that the browser shows when the keyboard is larger', () => {
    expect(freeHeight(568, 230, false, true)).toBe(230);
    expect(freeHeight(340, 130, true, true)).toBe(130);
  });

  it('does not make the space too small when the browser makes the page smaller', () => {
    expect(freeHeight(190, 190, true, true)).toBe(180);
  });

  it('uses the full page on a computer', () => {
    expect(freeHeight(900, 900, true, false)).toBe(900);
  });
});
