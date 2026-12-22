<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { PICTURE_SIZE, type Difficulty, type TrackChoice } from '@nightlane/shared';
import { DIFFICULTY_NAMES } from './difficulty.ts';

/**
 * All tracks that fit as small pictures side by side, for the host (KONZEPT.md,
 * section 8.5). A tap goes directly to a track. The line below each picture has
 * the color of the difficulty. The chosen track moves to the middle of the strip.
 */
const props = defineProps<{ choices: readonly TrackChoice[]; chosen: number }>();
const emit = defineEmits<{ choose: [index: number] }>();

/** Border around a track in its picture, for the width of the line. */
const PAD = PICTURE_SIZE * 0.08;
const VIEW = `${-PAD} ${-PAD} ${PICTURE_SIZE + 2 * PAD} ${PICTURE_SIZE + 2 * PAD}`;

const label = (difficulty: Difficulty, k: number): string => `Strecke ${k + 1} von ${props.choices.length}, ${DIFFICULTY_NAMES[difficulty]}`;

const root = ref<HTMLElement | null>(null);
/** The strip is a row, or a column when the phone lies across. */
function center(smooth: boolean): void {
  const box = root.value;
  const button = box?.children[props.chosen] as HTMLElement | undefined;
  if (!box || !button) return;
  box.scrollTo({
    left: button.offsetLeft - (box.clientWidth - button.offsetWidth) / 2,
    top: button.offsetTop - (box.clientHeight - button.offsetHeight) / 2,
    behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant',
  });
}
let observer: ResizeObserver | null = null;
onMounted(() => {
  // Also at the start, and when the phone turns.
  observer = new ResizeObserver(() => center(false));
  if (root.value) observer.observe(root.value);
});
onBeforeUnmount(() => observer?.disconnect());
watch(
  () => [props.chosen, props.choices.length],
  () => void nextTick(() => center(true)),
);

/** A mouse wheel only turns up and down. In a row, it moves the strip to the side. */
function onWheel(ev: WheelEvent): void {
  const box = root.value;
  if (!box || box.scrollWidth <= box.clientWidth || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
  ev.preventDefault();
  box.scrollLeft += ev.deltaY;
}
</script>

<template>
  <!-- The strip scrolls. A swipe over it is no swipe over the map. -->
  <div ref="root" class="strip" role="group" aria-label="Strecken" @pointerdown.stop @wheel.stop="onWheel">
    <button v-for="(c, k) in choices" :key="k" :class="[c.difficulty, { on: k === chosen }]" :aria-label="label(c.difficulty, k)" :title="label(c.difficulty, k)" :aria-pressed="k === chosen" @click="emit('choose', k)">
      <svg :viewBox="VIEW" aria-hidden="true"><polygon :points="c.picture.join(' ')" /></svg>
    </button>
  </div>
</template>

<style scoped>
.strip {
  /* The buttons have their place in the strip from here (offsetLeft). */
  position: relative;
  display: flex;
  /* safe: when the strip scrolls, its start stays in reach. */
  justify-content: safe center;
  gap: 6px;
  overflow: auto hidden;
  overscroll-behavior: contain;
  scrollbar-width: none;
}
.strip::-webkit-scrollbar {
  display: none;
}
button {
  --d: #5fe08a;
  position: relative;
  flex: none;
  width: 48px;
  height: 48px;
  padding: 6px 6px 9px;
  border: 1.5px solid transparent;
  border-radius: 11px;
  background: #131c33;
  color: #8fa3c7;
  cursor: pointer;
}
button.medium {
  --d: #ffc53d;
}
button.hard {
  --d: #ff7a6e;
}
button::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 3px;
  width: 14px;
  height: 2.5px;
  margin-left: -7px;
  border-radius: 2px;
  background: var(--d);
}
button:active {
  background: #1b2742;
}
button.on {
  border-color: var(--d);
  background: #1b2742;
  color: #fff;
}
svg {
  display: block;
  width: 100%;
  height: 100%;
}
polygon {
  vector-effect: non-scaling-stroke;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.6;
  stroke-linejoin: round;
}
</style>
