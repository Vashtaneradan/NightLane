<script setup lang="ts">
import { MAX_NAME_LENGTH, type PlayerInfo } from '@nightlane/shared';
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { playerColor, playerColorAlpha } from '../game/colors.ts';
import CloseButton from './CloseButton.vue';
import GliderIcon from './GliderIcon.vue';
import { freeHeight } from './keyboard.ts';

/** Change the own name on the whole screen, above the keyboard (KONZEPT.md, section 8.5). */
const props = defineProps<{ me: PlayerInfo }>();
const emit = defineEmits<{ done: [name: string] }>();

const name = ref(props.me.name);
const input = ref<HTMLInputElement | null>(null);

const color = computed(() => playerColor(props.me.color));
const colors = computed(() => ({
  '--c': color.value,
  '--ring': playerColorAlpha(props.me.color, 0.75),
  '--soft': playerColorAlpha(props.me.color, 0.26),
}));

// The keyboard of most phones covers the page and does not make it smaller. Only visualViewport shows what is free.
const free = reactive({ top: 0, width: 0, height: 0 });
let full = 0;
function measure(): void {
  const page = document.documentElement;
  const seen = window.visualViewport;
  // Some browsers make the page smaller for the keyboard. The largest height is the height without it.
  full = page.clientWidth === free.width ? Math.max(full, page.clientHeight) : page.clientHeight;
  free.width = page.clientWidth;
  free.top = seen?.offsetTop ?? 0;
  free.height = freeHeight(full, seen?.height ?? full, free.width > full, window.matchMedia('(pointer: coarse)').matches);
}
measure();
/** Little height, for example a phone across: glider and name side by side. */
const flat = computed(() => free.height < 280 && free.width >= 520);
/** The name is as large as the free width permits. */
const size = computed(() => {
  const room = Math.min(460, free.width - (flat.value ? 290 : 52));
  return `${Math.max(16, Math.min(flat.value ? 44 : 56, room / (Math.max(1, name.value.length) * 0.62)))}px`;
});

onMounted(() => {
  window.addEventListener('resize', measure);
  window.visualViewport?.addEventListener('resize', measure);
  window.visualViewport?.addEventListener('scroll', measure);
  input.value?.focus({ preventScroll: true });
  input.value?.select();
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', measure);
  window.visualViewport?.removeEventListener('resize', measure);
  window.visualViewport?.removeEventListener('scroll', measure);
});
</script>

<template>
  <div class="rename" :style="colors">
    <form :class="{ flat }" :style="{ top: `${free.top}px`, height: `${free.height}px` }" @submit.prevent="emit('done', name)">
      <CloseButton class="x" label="Namen übernehmen" />
      <div class="hero"><i /><GliderIcon :vehicle="me.vehicle" :color="color" /></div>
      <div class="field">
        <input ref="input" v-model="name" aria-label="Dein Name" :maxlength="MAX_NAME_LENGTH" autocomplete="nickname" enterkeyhint="done" :style="{ fontSize: size }" />
        <span>{{ name.length }} von {{ MAX_NAME_LENGTH }} Zeichen</span>
      </div>
    </form>
  </div>
</template>

<style scoped>
.rename {
  position: absolute;
  inset: 0;
  z-index: 20;
  overflow: hidden;
  background: radial-gradient(90% 45% at 50% 22%, var(--soft), transparent), #05080f;
  animation: show 0.15s ease-out;
}
@keyframes show {
  from {
    opacity: 0;
  }
}
form {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 18px;
  padding: max(16px, env(safe-area-inset-top)) 24px 12px;
}
.x {
  position: absolute;
  top: max(14px, env(safe-area-inset-top));
  right: max(16px, env(safe-area-inset-right));
  z-index: 1;
  width: 48px;
  height: 48px;
}
/* On a small phone, the glider gets smaller first. */
.hero {
  position: relative;
  flex: 0 1 95px;
  min-height: 0;
  aspect-ratio: 2;
}
.hero .glider {
  position: relative;
  width: 100%;
  height: 100%;
  filter: drop-shadow(0 0 16px var(--ring));
}
/* Trail of light from the left edge of the screen. */
.hero i {
  position: absolute;
  top: calc(50% - 3px);
  right: 82%;
  width: 60vw;
  height: 6px;
  border-radius: 3px;
  background: linear-gradient(90deg, transparent, var(--c));
}
.field {
  flex: none;
  width: 100%;
  max-width: 460px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
input {
  width: 100%;
  height: 72px;
  padding: 0;
  border: none;
  border-bottom: 3px solid var(--c);
  border-radius: 0;
  outline: none;
  background: none;
  color: var(--c);
  caret-color: #fff;
  font: inherit;
  font-weight: 800;
  text-align: center;
  -webkit-user-select: text;
  user-select: text;
}
input::selection {
  background: var(--soft);
}
.field span {
  font-size: 14px;
  color: #a9b7d3;
}
.flat {
  flex-direction: row;
  gap: 28px;
  padding: 10px max(84px, calc(env(safe-area-inset-right) + 72px)) 6px max(24px, env(safe-area-inset-left));
}
.flat .hero {
  flex: none;
  width: 150px;
}
.flat .field {
  flex: 0 1 460px;
  width: auto;
  min-width: 0;
}
.flat input {
  height: 60px;
}
@media (prefers-reduced-motion: reduce) {
  .rename {
    animation: none;
  }
}
</style>
