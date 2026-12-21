<script setup lang="ts">
import { computed } from 'vue';
import { encode } from 'uqr';
import { qrLogoBox } from './logo/qr.ts';

const props = defineProps<{ text: string }>();

/**
 * Quiet zone around the code, in modules. The QR standard asks for 4. The round
 * corners of the white area have the same radius, with the center on the corner
 * of the code. So the quiet zone has its full width at the corners too.
 */
const QUIET = 4;

/** The app icon in the middle of the code (KONZEPT.md, section 8.5). */
const icon = `${import.meta.env.BASE_URL}icon.svg`;

/**
 * Error correction H restores up to 30 % of the code, so the icon can cover the middle.
 * The modules under the icon are left out, so no bits show at its corners.
 */
const qr = computed(() => {
  const { size, data } = encode(props.text, { ecc: 'H', border: QUIET });
  const logo = qrLogoBox(size, QUIET);
  let d = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const under = x >= logo.from && x < logo.to && y >= logo.from && y < logo.to;
      if (data[y]?.[x] && !under) d += `M${x} ${y}h1v1h-1z`;
    }
  }
  return { size, d, logo };
});
</script>

<template>
  <svg class="qr" :viewBox="`0 0 ${qr.size} ${qr.size}`" shape-rendering="crispEdges" role="img" :aria-label="text">
    <rect :width="qr.size" :height="qr.size" :rx="QUIET" fill="#fff" shape-rendering="auto" />
    <path :d="qr.d" fill="#000" />
    <image
      :href="icon"
      :x="qr.logo.from + 0.25"
      :y="qr.logo.from + 0.25"
      :width="qr.logo.to - qr.logo.from - 0.5"
      :height="qr.logo.to - qr.logo.from - 0.5"
    />
  </svg>
</template>

<style scoped>
.qr {
  display: block;
  /* The width is often no whole number of pixels. Without this, the right edge loses a part of its round corners. */
  overflow: visible;
}
</style>
