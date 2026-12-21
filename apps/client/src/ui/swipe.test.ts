import { describe, expect, it } from 'vitest';
import { swipeStep } from './swipe.ts';

describe('swipe', () => {
  it('goes to the next one with a swipe to the left and back with a swipe to the right', () => {
    expect(swipeStep(-120, 10, 300)).toBe('next');
    expect(swipeStep(120, -10, 300)).toBe('back');
  });

  it('needs a long way or a fast finger', () => {
    expect(swipeStep(-30, 0, 400)).toBeNull();
    expect(swipeStep(-30, 0, 50)).toBe('next');
    expect(swipeStep(-12, 0, 10)).toBeNull();
    expect(swipeStep(50, 0, 2000)).toBe('back');
  });

  it('is nothing when the finger moves more up or down than to the side', () => {
    expect(swipeStep(-80, 90, 200)).toBeNull();
    expect(swipeStep(-80, 40, 200)).toBe('next');
  });
});
