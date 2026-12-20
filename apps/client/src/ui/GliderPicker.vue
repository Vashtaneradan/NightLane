<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';
import { sound } from '../audio/engine.ts';
import { VEHICLE_ROLES, VEHICLES } from '../game/vehicles.ts';
import GliderIcon from './GliderIcon.vue';
import GliderStatsView from './GliderStatsView.vue';

/** Choice of the own glider in the lobby (KONZEPT.md, section 8.8). */
const props = defineProps<{ selected: number; color: string; grid?: boolean; stats?: boolean }>();
const emit = defineEmits<{ choose: [vehicle: number] }>();

const list = ref<HTMLDivElement | null>(null);

/** Keep the chosen glider in view, for example after a reconnect. */
async function reveal(): Promise<void> {
  await nextTick();
  const el = list.value?.querySelector<HTMLElement>('[aria-pressed="true"]');
  el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
onMounted(reveal);
watch(() => props.selected, reveal);

/** Choose a glider and play a short rev of its drive sound (KONZEPT.md, section 8.6). */
function choose(i: number): void {
  sound.preview(i);
  emit('choose', i);
}
</script>

<template>
  <section class="picker">
    <div class="title">
      Gleiter: <strong :style="{ color }">{{ VEHICLES[selected]?.name ?? '' }}</strong>
      <span v-if="stats !== false && VEHICLE_ROLES[selected]"> · {{ VEHICLE_ROLES[selected] }}</span>
    </div>
    <div ref="list" class="list" :class="{ grid }" role="group" aria-label="Gleiter wählen">
      <button
        v-for="(v, i) in VEHICLES"
        :key="v.id"
        type="button"
        class="item"
        :class="{ on: i === selected }"
        :style="i === selected ? { borderColor: color, boxShadow: `0 0 10px ${color}66` } : undefined"
        :aria-pressed="i === selected"
        :aria-label="v.name"
        :title="v.name"
        data-sound=""
        @click="choose(i)"
      >
        <GliderIcon :vehicle="i" :color="color" />
      </button>
    </div>
    <GliderStatsView :vehicle="selected" :color="color" :on="stats !== false" />
  </section>
</template>

<style scoped>
.picker {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.title {
  font-size: 13px;
  color: var(--muted);
}
.title strong {
  font-weight: 700;
}
.list {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 2px 2px 6px;
  scrollbar-width: thin;
  touch-action: pan-x;
}
.list.grid {
  flex-wrap: wrap;
  overflow: visible;
  touch-action: manipulation;
}
.item {
  flex: none;
  width: 64px;
  height: 44px;
  padding: 4px 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #0c1220;
  border: 1.5px solid var(--line);
  border-radius: 10px;
}
.item :deep(svg) {
  width: 100%;
  height: 100%;
}
.item.on {
  background: #16203a;
}
</style>
