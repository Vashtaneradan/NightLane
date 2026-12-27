import { onBeforeUnmount, ref, watch, type Ref } from 'vue';

/**
 * A value that goes from 0 to 1 after on becomes true, for numbers that count
 * up. When on is false, it is 0. With "less motion", it is 1 at once.
 */
export function useRise(on: () => boolean, delayMs: number, ms: number): Ref<number> {
  const value = ref(0);
  let frame = 0;
  watch(
    on,
    (yes) => {
      cancelAnimationFrame(frame);
      value.value = yes && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0;
      if (!yes || value.value === 1) return;
      const from = performance.now() + delayMs;
      const step = (): void => {
        const left = 1 - Math.min(1, Math.max(0, (performance.now() - from) / ms));
        value.value = 1 - left * left * left;
        if (left > 0) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    },
    { immediate: true },
  );
  onBeforeUnmount(() => cancelAnimationFrame(frame));
  return value;
}
