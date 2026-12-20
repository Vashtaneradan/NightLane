<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { boundsOf, screenDirection, TrackGeometry, type PlayerInfo } from '@nightlane/shared';
import { playerColor, seamColor, seamName } from '../game/colors.ts';
import type { Session } from '../net/session.ts';

const props = defineProps<{ session: Session }>();
const emit = defineEmits<{ leave: [] }>();

const st = props.session.state;
const lobby = computed(() => st.lobby);

/** Connected devices in the order of the line. */
const line = computed<PlayerInfo[]>(() =>
  (lobby.value?.players ?? []).filter((p) => p.connected && p.position !== null).sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
);
const me = computed(() => lobby.value?.players.find((p) => p.id === st.you) ?? null);
const isHost = computed(() => me.value?.host === true);
const position = computed(() => me.value?.position ?? 0);

// The browser can turn its view when the phone lies flat. This counter makes the arrows follow.
const viewport = ref(0);
const onView = (): void => {
  viewport.value++;
};
onMounted(() => {
  window.addEventListener('resize', onView);
  screen.orientation?.addEventListener('change', onView);
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', onView);
  screen.orientation?.removeEventListener('change', onView);
});

const rotation = computed(() => {
  void viewport.value;
  void st.rotation;
  return props.session.effectiveRotation();
});

/** Screen edge for a world direction: 0 = north, 1 = east, 2 = south, 3 = west. */
const EDGES = ['top', 'right', 'bottom', 'left'] as const;
const upEdge = computed(() => EDGES[screenDirection(rotation.value, 0)]);
const eastEdge = computed(() => EDGES[screenDirection(rotation.value, 1)]);
const westEdge = computed(() => EDGES[screenDirection(rotation.value, 3)]);
const east = computed(() => line.value[position.value + 1] ?? null);
const west = computed(() => (position.value > 0 ? (line.value[position.value - 1] ?? null) : null));

/** Preview of the line: devices and track in world mm, seen from the host (KONZEPT.md, section 7.4). */
const preview = computed(() => {
  const plan = lobby.value?.plan;
  if (!plan || plan.tiles.length === 0) return null;
  const b = boundsOf(plan.tiles);
  const pad = 4;
  const tiles = plan.tiles.map((t) => {
    const player = lobby.value?.players.find((p) => p.id === t.player) ?? null;
    return { ...t, player, mine: t.player === st.you, chosen: player?.tile === t.tile };
  });
  let road = '';
  let start: { x: number; y: number; angle: number } | null = null;
  if (plan.track) {
    const geo = new TrackGeometry(plan.track);
    road = geo
      .sampleOffsetLine(0, 3)
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const s0 = geo.segStartPose[0];
    if (s0) start = { x: s0.x, y: s0.y, angle: (s0.heading * 180) / Math.PI };
  }
  const length = plan.track ? plan.track.segments.reduce((sum, seg) => sum + seg.length, 0) : 0;
  return {
    viewBox: `${b.minX - pad} ${-b.maxY - pad} ${b.maxX - b.minX + 2 * pad} ${b.maxY - b.minY + 2 * pad}`,
    tiles,
    road,
    width: plan.track?.width ?? 0,
    start,
    length,
    seams: plan.tiles.slice(1).map((t, i) => ({ x: t.x, i })),
    // Text size in mm, from the narrowest device.
    unit: Math.min(...plan.tiles.map((t) => t.w)) / 10,
  };
});

function choose(index: number): void {
  props.session.chooseTile(index);
}

function start(): void {
  props.session.send({ t: 'start' });
}

const link = computed(() => `${location.origin}${location.pathname}?room=${st.code}`);
const copied = ref(false);
async function share(): Promise<void> {
  try {
    if (navigator.share) {
      await navigator.share({ title: 'NightLane', text: `Raum ${st.code}`, url: link.value });
      return;
    }
    await navigator.clipboard.writeText(link.value);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1500);
  } catch {
    // Share sheet closed.
  }
}

function nextTrack(): void {
  props.session.send({ t: 'track' });
}
</script>

<template>
  <div class="lobby">
    <!-- Control display at the screen edges (KONZEPT.md, section 6.2, step 4 and 5). -->
    <button class="edge up" :class="upEdge" title="Tippen dreht den Pfeil" @click="session.rotate()">
      <span class="arrow">↑</span>
      <span class="label">diese Seite zeigt nach oben</span>
    </button>
    <!-- Both devices at one edge show the same color and letter, so it is clear which edges touch. -->
    <div v-if="east" class="edge neighbor" :class="eastEdge" :style="{ color: seamColor(position) }">
      <span class="arrow">↑</span>
      <span class="seam">{{ seamName(position) }}</span>
      <span class="label">{{ east.position! + 1 }} {{ east.name }}</span>
    </div>
    <div v-if="west" class="edge neighbor" :class="westEdge" :style="{ color: seamColor(position - 1) }">
      <span class="arrow">↑</span>
      <span class="seam">{{ seamName(position - 1) }}</span>
      <span class="label">{{ west.position! + 1 }} {{ west.name }}</span>
    </div>

    <main class="content">
      <header>
        <div class="room">
          Raum <strong>{{ st.code }}</strong>
        </div>
        <button class="small" @click="share">{{ copied ? 'Kopiert' : 'Link teilen' }}</button>
      </header>

      <div v-if="me" class="me">
        <div class="big" :style="{ color: playerColor(me.color) }">{{ position + 1 }}</div>
        <div>
          <div class="name">{{ me.name }}<span v-if="me.host" class="muted"> · Host</span></div>
          <div class="muted">Kachel {{ position + 1 }} · {{ me.tile === null ? 'nach Beitritt' : 'gewählt' }}</div>
        </div>
      </div>

      <section>
        <h2>Vorlage „Eine Linie“</h2>
        <p class="muted">
          Leg die Handys hochkant nebeneinander und tippe auf die Kachel, an der dein Handy liegt. Der weiße Pfeil am Rand muss zur
          Oberkante der Vorlage zeigen. Wenn nicht: auf den Pfeil tippen. Gleiche Farbe und gleicher Buchstabe zeigen, welche Kanten
          aneinanderliegen.
        </p>
        <svg v-if="preview" class="preview" :viewBox="preview.viewBox">
          <g transform="scale(1 -1)">
            <g v-for="t in preview.tiles" :key="t.tile" class="ptile" @click="choose(t.tile)">
              <rect
                :x="t.x + 0.6"
                :y="t.y + 0.6"
                :width="t.w - 1.2"
                :height="t.h - 1.2"
                rx="5"
                :stroke="t.player ? playerColor(t.player.color) : '#8a97b4'"
                :stroke-dasharray="t.chosen ? undefined : '4 3'"
                :fill="t.mine && t.player ? playerColor(t.player.color) + '30' : '#0c1220'"
              />
            </g>
            <path v-if="preview.road" :d="preview.road" class="road" :stroke-width="preview.width" />
            <path v-if="preview.road" :d="preview.road" class="roadline" />
            <rect
              v-if="preview.start"
              :x="preview.start.x - 1"
              :y="preview.start.y - preview.width / 2"
              width="2"
              :height="preview.width"
              fill="#e8eefc"
              :transform="`rotate(${preview.start.angle} ${preview.start.x} ${preview.start.y})`"
            />
            <line
              v-for="seam in preview.seams"
              :key="seam.i"
              :x1="seam.x"
              :x2="seam.x"
              :y1="-200"
              :y2="200"
              :stroke="seamColor(seam.i)"
              stroke-width="1.2"
              stroke-dasharray="3 3"
            />
          </g>
          <g v-for="t in preview.tiles" :key="'n' + t.tile" class="plabel" @click="choose(t.tile)">
            <text :x="t.x + t.w / 2" :y="-(t.y + t.h) + preview.unit * 3" class="num" :font-size="preview.unit * 2.4">{{ t.tile + 1 }}</text>
            <text :x="t.x + t.w / 2" :y="-(t.y + t.h) + preview.unit * 4.6" class="who" :font-size="preview.unit * 1.3" :fill="t.player ? playerColor(t.player.color) : undefined">
              {{ t.player?.name ?? '' }}
            </text>
          </g>
          <text v-for="seam in preview.seams" :key="'s' + seam.i" :x="seam.x" :y="-preview.tiles[0]!.y - preview.unit" class="seamtext" :font-size="preview.unit * 2" :fill="seamColor(seam.i)">
            {{ seamName(seam.i) }}
          </text>
        </svg>
        <div v-if="lobby?.plan.track" class="trackinfo">
          <span class="muted">Strecke {{ lobby.plan.variant + 1 }} von {{ lobby.plan.variants }} · {{ ((preview?.length ?? 0) / 10).toFixed(0) }} cm</span>
          <button v-if="isHost && lobby.plan.variants > 1" class="small" @click="nextTrack">Andere Strecke</button>
        </div>
      </section>

      <section class="actions">
        <template v-if="isHost">
          <button class="primary" :disabled="!lobby?.plan.ok" @click="start">Rennen starten</button>
          <p v-if="lobby && !lobby.plan.ok" class="warn">{{ lobby.plan.reason }}</p>
        </template>
        <p v-else class="muted">Der Host startet das Rennen.</p>
        <p class="muted tip">Handys bündig nebeneinanderlegen, Bildschirmdrehung sperren, Helligkeit hoch.</p>
        <button class="small ghost" @click="emit('leave')">Raum verlassen</button>
      </section>
    </main>
  </div>
</template>

<style scoped>
.lobby {
  position: fixed;
  inset: 0;
  overflow: hidden;
}
.content {
  position: absolute;
  inset: 44px;
  overflow: auto;
  display: grid;
  align-content: start;
  gap: 16px;
  max-width: 420px;
  margin: 0 auto;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.room {
  font-size: 18px;
  color: var(--muted);
}
.room strong {
  font-size: 30px;
  letter-spacing: 0.2em;
  color: var(--text);
}
.me {
  display: flex;
  align-items: center;
  gap: 14px;
}
.big {
  font-size: 64px;
  font-weight: 800;
  line-height: 1;
  text-shadow: 0 0 24px currentColor;
}
.name {
  font-size: 18px;
  font-weight: 700;
}
h2 {
  font-size: 15px;
  margin: 0 0 4px;
}
.muted {
  color: var(--muted);
  font-size: 13px;
  margin: 0;
}
.preview {
  width: 100%;
  max-height: 46vh;
  margin-top: 10px;
}
.ptile,
.plabel {
  cursor: pointer;
}
.ptile rect {
  stroke-width: 1.4;
}
.road {
  fill: none;
  stroke: #1b2333;
  stroke-linejoin: round;
  opacity: 0.9;
  pointer-events: none;
}
.roadline {
  fill: none;
  stroke: #8fa3c7;
  stroke-width: 0.6;
  stroke-dasharray: 3 3;
  pointer-events: none;
}
.plabel .num {
  font-weight: 800;
  fill: #e8eefc;
  text-anchor: middle;
}
.plabel .who {
  text-anchor: middle;
}
.seamtext {
  font-weight: 800;
  text-anchor: middle;
}
.trackinfo {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.actions {
  display: grid;
  gap: 8px;
}
button {
  font: inherit;
  color: var(--text);
  background: #16203a;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 14px;
}
button.primary {
  font-size: 18px;
  background: #1b4a6b;
  border-color: #56b4e9;
}
button.small {
  font-size: 13px;
  padding: 6px 10px;
}
button.ghost {
  background: none;
  justify-self: start;
}
button:disabled {
  opacity: 0.45;
}
.warn {
  color: #f0a020;
  font-size: 13px;
  margin: 0;
}
.tip {
  margin-top: 6px;
}

/* Arrows at the screen edges. Each edge turns the arrow to point outwards. */
.edge {
  position: absolute;
  display: flex;
  align-items: center;
  gap: 6px;
  background: none;
  border: none;
  padding: 4px;
  font-size: 12px;
  white-space: nowrap;
  z-index: 2;
}
.edge .arrow {
  font-size: 30px;
  line-height: 1;
  font-weight: 800;
}
.edge.up {
  color: var(--text);
}
.edge .seam {
  font-size: 20px;
  font-weight: 800;
}
.edge.up .arrow {
  font-size: 38px;
  text-shadow: 0 0 14px rgba(255, 255, 255, 0.5);
}
.edge.top {
  top: max(2px, env(safe-area-inset-top));
  left: 50%;
  transform: translateX(-50%);
}
.edge.bottom {
  bottom: max(2px, env(safe-area-inset-bottom));
  left: 50%;
  transform: translateX(-50%) rotate(180deg);
}
/* Centered on the edge, turned, then moved inwards by half its height. */
.edge.right {
  right: 0;
  top: 50%;
  transform: translate(50%, -50%) rotate(90deg) translateY(50%);
}
.edge.left {
  left: 0;
  top: 50%;
  transform: translate(-50%, -50%) rotate(-90deg) translateY(50%);
}
</style>
