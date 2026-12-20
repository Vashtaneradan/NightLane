<script setup lang="ts">
import { computed } from 'vue';
import { encode } from 'uqr';

const props = defineProps<{ text: string }>();

// One path for all dark modules. The white quiet zone is part of the code.
const qr = computed(() => {
  const { size, data } = encode(props.text, { ecc: 'M', border: 3 });
  let d = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[y]?.[x]) d += `M${x} ${y}h1v1h-1z`;
    }
  }
  return { size, d };
});
</script>

<template>
  <svg class="qr" :viewBox="`0 0 ${qr.size} ${qr.size}`" shape-rendering="crispEdges" role="img" :aria-label="text">
    <rect :width="qr.size" :height="qr.size" fill="#fff" />
    <path :d="qr.d" fill="#000" />
  </svg>
</template>

<style scoped>
.qr {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
