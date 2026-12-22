<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { boundsOf, trackDifficulty, TrackGeometry, type Difficulty, type LobbyPlan, type PlayerInfo } from '@nightlane/shared';
import { playerColor } from '../game/colors.ts';
import { labelSpot } from '../game/lobbyMap.ts';
import GliderIcon from './GliderIcon.vue';

/**
 * Map of the lobby (KONZEPT.md, section 8.5): the devices as they lie on the
 * table, seen from the host, with the track and with the glider and the name of
 * each player next to the road. The difficulty of the track is on the lower
 * frame of the map. For the host, a pen next to it opens the track settings.
 */
const props = defineProps<{
  plan: LobbyPlan;
  players: readonly PlayerInfo[];
  you: string | null;
  /** The devices have links at their edges. */
  linked: boolean;
  /** Show the pen next to the difficulty: this player can change the track. */
  editable?: boolean;
}>();
const emit = defineEmits<{ choose: [tile: number]; edit: [] }>();

const root = ref<HTMLElement | null>(null);
/** Free area for the map in px. */
const area = shallowRef({ w: 0, h: 0 });
let observer: ResizeObserver | null = null;
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    if (entry) area.value = { w: entry.contentRect.width, h: entry.contentRect.height };
  });
  if (root.value) observer.observe(root.value);
});
onBeforeUnmount(() => observer?.disconnect());

/** Border around the devices, in world mm. */
const PAD = 2;

const tiles = computed(() =>
  props.plan.tiles.map((t) => {
    const player = props.players.find((p) => p.id === t.player) ?? null;
    const loose = (props.plan.loose ?? []).includes(t.player);
    return { ...t, player, color: player ? playerColor(player.color) : '#8a97b4', mine: t.player === props.you, chosen: props.linked ? !loose : player?.tile === t.tile, loose };
  }),
);

const box = computed(() => {
  const b = boundsOf(props.plan.tiles);
  return { x: b.minX - PAD, y: -b.maxY - PAD, w: b.maxX - b.minX + 2 * PAD, h: b.maxY - b.minY + 2 * PAD };
});

const track = computed(() => {
  const def = props.plan.track;
  if (!def) return null;
  const geo = new TrackGeometry(def);
  const line = geo.sampleOffsetLine(0, 3);
  const path = (points: readonly { x: number; y: number }[]): string => points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const s0 = geo.segStartPose[0];
  // Banked curves: red and white curbs at the outer edge, as in the race.
  const banked: string[] = [];
  for (const zone of def.grip ?? []) {
    const seg = def.segments[zone.seg];
    if (!seg || zone.kind !== 'banked') continue;
    // Positive offsets are on the left. The outer side of a left turn is on the right.
    const outer = seg.curvature > 0 ? -1 : 1;
    const n = Math.max(2, Math.ceil(seg.length / 3));
    banked.push(path(Array.from({ length: n + 1 }, (_, k) => geo.offsetPoseAt(zone.seg, (seg.length * k) / n, outer * (def.width / 2 - 1), false))));
  }
  // The middle of the upper diagonal of a figure eight: drawn again over the
  // other diagonal, as a bridge (with a frame) or as a crossing (an X).
  let over: { d: string; bridge: boolean } | null = null;
  const c = def.crossing;
  const seg = c ? def.segments[c.b] : undefined;
  if (c && seg) {
    const span = Math.min(seg.length / 2, def.width / Math.max(0.3, c.sin) / 2 + 10);
    over = { d: path([geo.centerPose(c.b, seg.length / 2 - span), geo.centerPose(c.b, seg.length / 2 + span)]), bridge: c.bridge };
  }
  return { line, road: path(line), width: def.width, start: s0 ? { x: s0.x, y: s0.y, angle: (s0.heading * 180) / Math.PI } : null, banked, over };
});

const DIFFICULTY_NAMES: Record<Difficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const difficulty = computed(() => (props.plan.track ? trackDifficulty(props.plan.track) : null));

/** Size of a label with the glider, and of a label with only the name, in px. */
const GLIDER_LABEL = { w: 48, h: 44 };
const NAME_HEIGHT = 22;
/** Space for the labels above a line of narrow devices, in px. */
const ABOVE = 46;
/** Space for the lower half of the difficulty label and of the pen, below the devices, in px. */
const BELOW = 16;

/** One line of devices: none lies above another one. */
const oneLine = computed(() => {
  const sorted = [...props.plan.tiles].sort((a, b) => a.x - b.x);
  return sorted.every((t, i) => i === 0 || t.x >= sorted[i - 1]!.x + sorted[i - 1]!.w - 1e-6);
});

/**
 * Size of the map and place of the labels. Large devices have the glider and
 * the name inside. Narrow devices in one line have them above, all other small
 * devices only have the name.
 */
const view = computed(() => {
  const w = area.value.w;
  const h = area.value.h - BELOW;
  const b = box.value;
  // Too low for a map, for example a phone across in the connect mode.
  if (w <= 0 || h < 50 || props.plan.tiles.length === 0) return null;
  const small = (scale: number): boolean => props.plan.tiles.some((t) => t.w * scale < 62 || t.h * scale < 62);
  let scale = Math.min(w / b.w, h / b.h);
  let labels: 'inside' | 'above' | 'name' = 'inside';
  if (small(scale)) {
    labels = oneLine.value && h > 2 * ABOVE ? 'above' : 'name';
    if (labels === 'above') scale = Math.min(w / b.w, (h - ABOVE) / b.h);
  }
  // The difficulty is at the lower right corner of the lowest device, the right one of two.
  const corner = props.plan.tiles.reduce((a, t) => (t.y < a.y - 1 || (t.y < a.y + 1 && t.x > a.x) ? t : a));
  const road = (track.value?.line ?? []).map((p) => ({ x: (p.x - b.x) * scale, y: (-p.y - b.y) * scale }));
  return {
    scale,
    labels,
    width: b.w * scale,
    height: b.h * scale,
    corner: { x: (corner.x + corner.w - b.x) * scale, y: (-corner.y - b.y) * scale },
    names: tiles.value.map((t) => {
      const px = { x: (t.x - b.x) * scale, y: (-(t.y + t.h) - b.y) * scale, w: t.w * scale, h: t.h * scale };
      const base = { tile: t.tile, player: t.player, color: t.color, loose: t.loose, max: labels === 'name' ? px.w : px.w - 4 };
      if (labels === 'above') return { ...base, x: px.x + px.w / 2, y: -6 };
      // About the width of the name in its font.
      const text = Math.min(px.w - 6, (t.player?.name.length ?? 0) * 8 + 12);
      const size = labels === 'inside' ? { w: Math.max(GLIDER_LABEL.w, text), h: GLIDER_LABEL.h } : { w: text, h: NAME_HEIGHT };
      return { ...base, ...labelSpot(px, size, road, (track.value?.width ?? 0) * scale) };
    }),
  };
});
</script>

<template>
  <div ref="root" class="map">
    <div v-if="view" class="fit" :class="view.labels" :style="{ width: `${view.width}px`, height: `${view.height}px` }">
      <svg :viewBox="`${box.x} ${box.y} ${box.w} ${box.h}`" role="img" aria-label="Karte: Geräte und Strecke">
        <g transform="scale(1 -1)">
          <rect
            v-for="t in tiles"
            :key="t.tile"
            class="tile"
            :class="{ mine: t.mine, loose: t.loose, open: !t.chosen }"
            :x="t.x"
            :y="t.y"
            :width="t.w"
            :height="t.h"
            rx="7"
            :stroke="t.color"
            :fill="t.color"
            @click="emit('choose', t.tile)"
          />
          <template v-if="track">
            <path :d="track.road" class="border" :stroke-width="track.width + 2 / view.scale" />
            <path :d="track.road" class="road" :stroke-width="track.width" />
            <path :d="track.road" class="line" />
            <template v-for="(d, i) in track.banked" :key="i">
              <path :d="d" class="curb" />
              <path :d="d" class="curb red" />
            </template>
            <template v-if="track.over">
              <path :d="track.over.d" class="border" :class="{ bridge: track.over.bridge }" :stroke-width="track.width + (track.over.bridge ? 5 : 2 / view.scale)" />
              <path :d="track.over.d" class="road" :stroke-width="track.width" />
              <path :d="track.over.d" class="line" />
            </template>
            <rect
              v-if="track.start"
              class="start"
              :x="track.start.x - 1.4 / view.scale"
              :y="track.start.y - track.width / 2"
              :width="2.8 / view.scale"
              :height="track.width"
              :transform="`rotate(${track.start.angle} ${track.start.x} ${track.start.y})`"
            />
          </template>
        </g>
      </svg>
      <div v-for="n in view.names" :key="n.tile" class="who" :class="{ loose: n.loose }" :style="{ left: `${n.x}px`, top: `${n.y}px`, maxWidth: `${n.max}px`, color: n.color }">
        <GliderIcon v-if="n.player && view.labels !== 'name'" :vehicle="n.player.vehicle" :color="n.color" />
        <span>{{ n.player?.name ?? '' }}</span>
      </div>
      <div v-if="difficulty || editable" class="about" :class="difficulty" :style="{ left: `${view.corner.x}px`, top: `${view.corner.y}px` }">
        <span v-if="difficulty" class="difficulty" title="Schwierigkeit der Strecke">{{ DIFFICULTY_NAMES[difficulty] }}</span>
        <button v-if="editable" class="edit" aria-label="Strecke einstellen" title="Strecke einstellen" @click="emit('edit')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16 5l3 3L8 19z" /></svg>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.map {
  /* The map does not make its area larger: it takes the free space. */
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: visible;
}
.fit {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  /* The label below the devices counts for the height. */
  margin-top: -8px;
}
.fit.above {
  /* The labels above the devices count too. */
  margin-top: 18px;
}
svg {
  display: block;
  width: 100%;
  height: 100%;
}
.tile {
  cursor: pointer;
  vector-effect: non-scaling-stroke;
  stroke-width: 1.2;
  stroke-opacity: 0.6;
  fill-opacity: 0.05;
}
.tile.mine {
  stroke-width: 2.2;
  stroke-opacity: 1;
  fill-opacity: 0.2;
}
.tile.open {
  stroke-dasharray: 7 5;
}
.tile.loose {
  opacity: 0.5;
}
path,
.start {
  fill: none;
  pointer-events: none;
}
.border {
  stroke: #56678a;
  stroke-linejoin: round;
}
.border.bridge {
  stroke: #c9d3e6;
}
.road {
  stroke: #202a40;
  stroke-linejoin: round;
}
.line {
  vector-effect: non-scaling-stroke;
  stroke: #8fa3c7;
  stroke-width: 1;
  stroke-dasharray: 5 5;
}
.curb {
  vector-effect: non-scaling-stroke;
  stroke: #f2f2f2;
  stroke-width: 2.4;
}
.curb.red {
  stroke: #e5484d;
  stroke-dasharray: 4 4;
}
.start {
  fill: #e8eefc;
}
.who {
  position: absolute;
  transform: translate(-50%, -50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 4px 6px;
  border-radius: 9px;
  background: rgba(5, 8, 15, 0.82);
  font-size: 13px;
  font-weight: 700;
  line-height: 1.15;
  pointer-events: none;
}
.who span {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.who .glider {
  flex: none;
  width: 36px;
  height: 18px;
}
.who.loose {
  opacity: 0.6;
}
.fit.above .who {
  transform: translate(-50%, -100%);
  padding: 0;
  background: none;
  font-size: 12px;
}
.fit.name .who {
  padding: 3px 4px;
  font-size: 12px;
}
/* In the middle of the frame line, next to the round corner. */
.about {
  position: absolute;
  transform: translate(calc(-100% - 6px), -50%);
  display: flex;
  align-items: center;
  gap: 3px;
  color: #8fa3c7;
  pointer-events: none;
}
.about.easy {
  color: #5fe08a;
}
.about.medium {
  color: #ffc53d;
}
.about.hard {
  color: #ff7a6e;
}
.difficulty {
  padding: 2px 8px;
  border: 1.5px solid currentColor;
  border-radius: 999px;
  background: #0a1020;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.25;
}
/* The pen belongs to the label: the same color and line, side by side. */
.edit {
  position: relative;
  flex: none;
  width: 30px;
  height: 30px;
  padding: 6px;
  border: 1.5px solid currentColor;
  border-radius: 50%;
  background: #0a1020;
  color: inherit;
  cursor: pointer;
  pointer-events: auto;
}
/* The area for the finger is larger than the button. */
.edit::before {
  content: '';
  position: absolute;
  inset: -8px;
  border-radius: 50%;
}
.edit:active {
  background: #1b2742;
}
.edit path {
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
