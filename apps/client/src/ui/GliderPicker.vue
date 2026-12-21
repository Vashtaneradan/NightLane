<script setup lang="ts">
import { computed } from 'vue';
import { sound } from '../audio/engine.ts';
import { GLIDER_GROUPS, VEHICLE_ROLES, VEHICLES } from '../game/vehicles.ts';
import GliderIcon from './GliderIcon.vue';
import GliderStatsView from './GliderStatsView.vue';

/**
 * Choice of the own glider in the lobby (KONZEPT.md, section 8.8). A tile shows
 * the chosen glider with its name, its role and its properties. Below it are
 * all gliders as small buttons, in groups by their strongest property.
 */
const props = defineProps<{ selected: number; color: string; stats: boolean }>();
const emit = defineEmits<{ choose: [vehicle: number] }>();

/** Color of the gliders that are not chosen. */
const IDLE = '#aeb9d0';

const index = new Map(VEHICLES.map((v, i) => [v.id, i]));
const groups = GLIDER_GROUPS.map((g) => ({
  ...g,
  items: g.ids.map((id) => index.get(id)).filter((i): i is number => i !== undefined),
}));
const group = computed(() => groups.find((g) => g.items.includes(props.selected)));

/** Choose a glider and play a short rev of its drive sound (KONZEPT.md, section 8.6). */
function choose(i: number): void {
  sound.preview(i);
  emit('choose', i);
}
</script>

<template>
  <div class="picker" :style="{ '--c': color }">
    <div class="tile">
      <div class="head">
        <strong class="name">{{ VEHICLES[selected]?.name ?? '' }}</strong>
        <span v-if="stats && VEHICLE_ROLES[selected]" class="role" :style="{ color: group?.color }">{{ VEHICLE_ROLES[selected] }}</span>
      </div>
      <!-- The chosen glider flies in on its light trail (like the logo on the start screen). -->
      <div class="stage" aria-hidden="true">
        <i class="trail" />
        <i class="edge top" />
        <i class="edge bottom" />
        <div :key="selected" class="art"><GliderIcon :vehicle="selected" :color="color" /></div>
      </div>
      <GliderStatsView :vehicle="selected" :color="color" :on="stats" />
    </div>
    <div class="groups" role="group" aria-label="Gleiter wählen">
      <div v-for="g in groups" :key="g.label" class="group">
        <span v-if="stats" class="label" :style="{ color: g.color }"><i :style="{ background: g.color }" />{{ g.label }}</span>
        <div class="items">
          <button
            v-for="i in g.items"
            :key="i"
            type="button"
            class="item"
            :class="{ on: i === selected }"
            :style="{ '--g': g.color }"
            :aria-pressed="i === selected"
            :aria-label="VEHICLES[i]?.name"
            :title="VEHICLES[i]?.name"
            data-sound=""
            @click="choose(i)"
          >
            <GliderIcon :vehicle="i" :color="i === selected ? color : IDLE" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.picker {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* Tile of the chosen glider. */
.tile {
  /* Width of the large glider: 190 px, less on narrow screens. */
  --gw: min(190px, 54cqw);
  position: relative;
  overflow: hidden;
  container-type: inline-size;
  padding-bottom: 16px;
  border: 1px solid color-mix(in oklab, var(--c) 35%, transparent);
  border-radius: 18px;
  background:
    radial-gradient(90% 60% at 70% 42%, color-mix(in oklab, var(--c) 16%, transparent), transparent 70%),
    linear-gradient(180deg, #0f1730, #090e1b);
}
.head {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 14px 18px 0;
}
.name {
  font-size: 34px;
  font-weight: 800;
  line-height: 1.05;
}
.role {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.05em;
}
.stage {
  position: relative;
  height: calc(var(--gw) / 2 + 14px);
  margin: 2px 0 12px;
}
.trail,
.edge {
  position: absolute;
  left: 0;
  /* The trail ends under the drive of the glider. */
  width: calc(100cqw - 18px - 0.8 * var(--gw));
}
.trail {
  top: calc(50% - 2.5px);
  height: 5px;
  border-radius: 3px;
  background: linear-gradient(90deg, transparent, var(--c));
  box-shadow: 0 0 18px var(--c);
}
.edge {
  left: 40px;
  width: calc(100cqw - 58px - 0.8 * var(--gw));
  height: 1.5px;
  background: linear-gradient(90deg, transparent, color-mix(in oklab, var(--c) 40%, transparent));
}
.edge.top {
  top: calc(50% - 11px);
}
.edge.bottom {
  top: calc(50% + 10px);
}
.art {
  position: absolute;
  top: 7px;
  right: 18px;
  width: var(--gw);
  aspect-ratio: 2;
  filter: drop-shadow(0 0 12px var(--c));
  animation: fly-in 0.28s ease-out;
}
.art :deep(svg) {
  display: block;
  width: 100%;
  height: 100%;
}
@keyframes fly-in {
  from {
    transform: translateX(-18px);
    opacity: 0.3;
  }
}
@media (prefers-reduced-motion: reduce) {
  .art {
    animation: none;
  }
}
.tile :deep(.stats),
.tile :deep(.off) {
  padding: 0 18px;
}

/* All gliders, in groups. Two rows of six buttons fill the width. */
.groups {
  container-type: inline-size;
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
}
.group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.label {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  line-height: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  white-space: nowrap;
}
.label i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.items {
  display: flex;
  gap: 6px;
}
.item {
  position: relative;
  overflow: hidden;
  /* Six buttons, four small gaps and one gap between groups (1 px spare for rounding). */
  width: calc((100cqw - 37px) / 6);
  height: 52px;
  padding: 7px 4px 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text);
  background: #0d1424;
  border: 1px solid rgba(143, 163, 199, 0.16);
  border-radius: 10px;
}
.item::before {
  content: '';
  position: absolute;
  inset: 0 0 auto;
  height: 3px;
  background: var(--g);
}
.item :deep(svg) {
  width: 100%;
  height: 100%;
}
.item.on {
  background: color-mix(in oklab, var(--c) 15%, #0d1424);
  border-color: var(--c);
  box-shadow: 0 0 10px color-mix(in oklab, var(--c) 40%, transparent);
}

/* Very small phones (320 px wide): smaller gaps, so that two rows are still enough. */
@media (max-width: 340px) {
  .groups {
    gap: 8px;
  }
  .item {
    width: calc((100cqw - 33px) / 6);
  }
  .label {
    letter-spacing: 0.03em;
  }
}
/* Low screens: a smaller tile, so that the menu is not higher than the screen. */
@media (orientation: portrait) and (max-height: 600px) {
  .tile {
    --gw: min(150px, 46cqw);
  }
  .name {
    font-size: 28px;
  }
  .item {
    height: 46px;
  }
}
/* Phone across: tile and buttons side by side, so that the menu is not higher than the screen. */
@media (orientation: landscape) and (max-height: 560px) {
  .picker {
    flex-direction: row;
    align-items: center;
  }
  .tile,
  .groups {
    flex: 1;
    min-width: 0;
  }
  .tile {
    --gw: min(150px, 42cqw);
  }
  .name {
    font-size: 28px;
  }
}
</style>
