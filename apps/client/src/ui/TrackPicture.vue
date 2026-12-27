<script setup lang="ts">
import { PICTURE_SIZE } from '@nightlane/shared';

/** A track as a small picture: one line in the text color (KONZEPT.md, section 8.5). */
defineProps<{ picture: readonly number[] }>();

/** Border around the track, for the width of the line. */
const PAD = PICTURE_SIZE * 0.08;
const VIEW = `${-PAD} ${-PAD} ${PICTURE_SIZE + 2 * PAD} ${PICTURE_SIZE + 2 * PAD}`;
</script>

<template>
  <svg class="track-picture" :viewBox="VIEW" aria-hidden="true"><polygon :points="picture.join(' ')" /></svg>
</template>

<style scoped>
.track-picture {
  display: block;
}
polygon {
  vector-effect: non-scaling-stroke;
  fill: none;
  stroke: currentColor;
  stroke-width: var(--track-line, 2.6);
  stroke-linejoin: round;
}
</style>
