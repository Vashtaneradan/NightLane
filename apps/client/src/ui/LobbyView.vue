<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { boundsOf, DEFAULT_ELEMENTS, ELEMENT_NAMES, MAX_NAME_LENGTH, screenDirection, seamsOf, TEMPLATE_NAMES, TEMPLATES, TrackGeometry, type PlayerInfo, type Template, type TrackDef, type TrackElements } from '@nightlane/shared';
import { playerColor, seamColor, seamName } from '../game/colors.ts';
import type { Session } from '../net/session.ts';
import GliderIcon from './GliderIcon.vue';
import GliderPicker from './GliderPicker.vue';
import { VEHICLES } from '../game/vehicles.ts';
import QrCode from './QrCode.vue';
import FullscreenButton from './FullscreenButton.vue';
import SoundButton from './SoundButton.vue';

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
/** Seams of the own tile: the neighbor, the screen edge and the seam number for color and letter. One per edge, the longest. */
const neighbors = computed(() => {
  const tiles = lobby.value?.plan.tiles ?? [];
  const best = new Map<number, { dir: number; i: number; other: PlayerInfo; len: number }>();
  seamsOf(tiles).forEach((s, i) => {
    if (s.a !== position.value && s.b !== position.value) return;
    const dir = s.a === position.value ? s.dir : (s.dir + 2) % 4;
    const other = line.value[s.a === position.value ? s.b : s.a];
    const len = Math.abs(s.x2 - s.x1) + Math.abs(s.y2 - s.y1);
    if (other && len > (best.get(dir)?.len ?? 0)) best.set(dir, { dir, i, other, len });
  });
  return [...best.values()].map((n) => ({ ...n, edge: EDGES[screenDirection(rotation.value, n.dir)] }));
});
const edgeSides = computed(() => new Set(neighbors.value.map((n) => n.edge)));
const template = computed<Template>(() => lobby.value?.template ?? 'line');
// Track elements that the host can switch on and off (KONZEPT.md, section 7.5).
const ELEMENT_KEYS = Object.keys(DEFAULT_ELEMENTS) as (keyof TrackElements)[];
const elements = computed<TrackElements>(() => lobby.value?.elements ?? { ...DEFAULT_ELEMENTS });
function toggleElement(key: keyof TrackElements): void {
  props.session.send({ t: 'elements', elements: { [key]: !elements.value[key] } });
}
function chooseTemplate(t: Template): void {
  props.session.send({ t: 'template', template: t });
}

/** Kind of a track for the lobby, so two variants that look alike have different names. */
function trackKind(track: TrackDef): string {
  if (track.crossing) return track.crossing.bridge ? 'Acht mit Brücke' : 'Acht mit Kreuzung';
  return 'Rundkurs';
}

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
  let over: { d: string; bridge: boolean } | null = null;
  // Banked curves: red and white curbs at the outer edge, as in the race.
  const banked: string[] = [];
  if (plan.track) {
    const geo = new TrackGeometry(plan.track);
    road = geo
      .sampleOffsetLine(0, 3)
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const s0 = geo.segStartPose[0];
    if (s0) start = { x: s0.x, y: s0.y, angle: (s0.heading * 180) / Math.PI };
    const half = plan.track.width / 2;
    for (const zone of plan.track.grip ?? []) {
      const seg = plan.track.segments[zone.seg];
      if (!seg || zone.kind !== 'banked') continue;
      // Positive offsets are on the left. The outer side of a left turn is on the right.
      const outer = seg.curvature > 0 ? -1 : 1;
      const n = Math.max(2, Math.ceil(seg.length / 3));
      const pts: string[] = [];
      for (let k = 0; k <= n; k++) {
        const p = geo.offsetPoseAt(zone.seg, (seg.length * k) / n, outer * (half - 1), false);
        pts.push(`${k === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
      }
      banked.push(pts.join(' '));
    }
    // The middle of the upper diagonal of a figure eight: drawn again over the
    // other diagonal, as a bridge (with a frame) or as a crossing (an X).
    const c = plan.track.crossing;
    const seg = c ? plan.track.segments[c.b] : undefined;
    if (c && seg) {
      const span = Math.min(seg.length / 2, plan.track.width / Math.max(0.3, c.sin) / 2 + 10);
      const a = geo.centerPose(c.b, seg.length / 2 - span);
      const z = geo.centerPose(c.b, seg.length / 2 + span);
      over = { d: `M${a.x.toFixed(1)} ${a.y.toFixed(1)} L${z.x.toFixed(1)} ${z.y.toFixed(1)}`, bridge: c.bridge };
    }
  }
  const length = plan.track ? plan.track.segments.reduce((sum, seg) => sum + seg.length, 0) : 0;
  return {
    viewBox: `${b.minX - pad} ${-b.maxY - pad} ${b.maxX - b.minX + 2 * pad} ${b.maxY - b.minY + 2 * pad}`,
    tiles,
    road,
    over,
    banked,
    name: plan.track ? trackKind(plan.track) : '',
    width: plan.track?.width ?? 0,
    start,
    length,
    seams: seamsOf(plan.tiles).map((seam, i) => ({ ...seam, i })),
    // Text size in mm, from the narrowest device.
    unit: Math.min(...plan.tiles.map((t) => t.w)) / 10,
  };
});

// The own name can change in the lobby: tap it, type, Enter.
const editing = ref(false);
const draft = ref('');
const nameInput = ref<HTMLInputElement | null>(null);
async function editName(): Promise<void> {
  draft.value = me.value?.name ?? '';
  editing.value = true;
  await nextTick();
  nameInput.value?.select();
}
function saveName(): void {
  if (!editing.value) return;
  editing.value = false;
  props.session.rename(draft.value);
}

function choose(index: number): void {
  props.session.chooseTile(index);
}

function start(): void {
  props.session.send({ t: 'start' });
}

const link = computed(() => `${location.origin}${location.pathname}?room=${st.code}`);

// "Einladen": QR code to join (KONZEPT.md, section 5, step 1). "localhost" does not work on another device.
const showQr = ref(false);
// Menu of the host: template, track and elements (KONZEPT.md, section 5, step 3).
const showSettings = ref(false);
// The own glider is shown large. A tap opens the list of all gliders.
const pickGlider = ref(false);
// The list stays open after a choice, so the player can try several gliders. "Schließen" closes it.
function chooseGlider(v: number): void {
  props.session.chooseVehicle(v);
}
function leave(): void {
  if (window.confirm('Raum verlassen?')) emit('leave');
}
const localOnly = computed(() => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname));

function nextTrack(): void {
  props.session.send({ t: 'track' });
}
</script>

<template>
  <div class="lobby" :class="{ 'pad-top': edgeSides.has('top'), 'pad-bottom': edgeSides.has('bottom') }">
    <!-- Control display at the screen edges (KONZEPT.md, section 6.2, step 5). The arrow "this side points up" comes back later. -->
    <!-- Both devices at one edge show the same color and letter, so it is clear which edges touch. -->
    <div v-for="n in neighbors" :key="n.dir" class="edge neighbor" :class="n.edge" :style="{ color: seamColor(n.i) }">
      <span class="arrow">↑</span>
      <span class="seam">{{ seamName(n.i) }}</span>
      <span class="label">{{ n.other.position! + 1 }} {{ n.other.name }}</span>
    </div>

    <main class="content">
      <header>
        <div class="room">
          Raum <strong>{{ st.code }}</strong>
        </div>
        <button class="small invite" @click="showQr = true">Einladen</button>
      </header>

      <div v-if="me" class="me">
        <div class="big" :style="{ color: playerColor(me.color) }">{{ position + 1 }}</div>
        <div>
          <form v-if="editing" class="rename" @submit.prevent="saveName">
            <input
              ref="nameInput"
              v-model="draft"
              :maxlength="MAX_NAME_LENGTH"
              autocomplete="nickname"
              enterkeyhint="done"
              :style="{ color: playerColor(me.color) }"
              @blur="saveName"
            />
          </form>
          <button v-else class="name" title="Namen ändern" :style="{ color: playerColor(me.color) }" @click="editName">
            {{ me.name }} <span class="pen">✎</span><span v-if="me.host" class="muted"> · Host</span>
          </button>
          <div class="muted">{{ template === 'twoLines' ? 'Handys hochkant in zwei Reihen' : 'Handys hochkant nebeneinander' }}, dann deine Kachel antippen.</div>
        </div>
        <button class="glider" title="Gleiter wählen" @click="pickGlider = true">
          <GliderIcon :vehicle="me.vehicle" :color="playerColor(me.color)" />
          <span class="gname">{{ VEHICLES[me.vehicle]?.name }} <span class="pen">✎</span></span>
        </button>
      </div>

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
            <template v-for="(d, i) in preview.banked" :key="'b' + i">
              <path :d="d" class="curb" />
              <path :d="d" class="curb red" />
            </template>
            <template v-if="preview.over">
              <path v-if="preview.over.bridge" :d="preview.over.d" class="deck" :stroke-width="preview.width + 5" />
              <path :d="preview.over.d" class="road" :stroke-width="preview.width" />
              <path :d="preview.over.d" class="roadline" />
            </template>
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
              :x1="seam.x1"
              :x2="seam.x2"
              :y1="seam.y1"
              :y2="seam.y2"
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
          <text v-for="seam in preview.seams" :key="'s' + seam.i" :x="(seam.x1 + seam.x2) / 2" :y="seam.x1 === seam.x2 ? -Math.min(seam.y1, seam.y2) - preview.unit : -seam.y1 + preview.unit * 0.7" class="seamtext" :font-size="preview.unit * 2" :fill="seamColor(seam.i)">
            {{ seamName(seam.i) }}
          </text>
      </svg>
      <div class="trackinfo">
        <span class="muted">
          {{ TEMPLATE_NAMES[template] }}<template v-if="lobby?.plan.track"> · {{ preview?.name }} · {{ ((preview?.length ?? 0) / 10).toFixed(0) }} cm</template>
        </span>
        <button v-if="isHost" class="small settings" title="Strecke einstellen" @click="showSettings = true">⚙ Strecke</button>
      </div>
      <p v-if="lobby && !lobby.plan.ok" class="warn">{{ lobby.plan.reason }}</p>

      <div class="actions">
        <button v-if="isHost" class="primary" :disabled="!lobby?.plan.ok" @click="start">Rennen starten</button>
        <p v-else class="muted wait">Der Host startet das Rennen.</p>
        <div class="corner">
          <FullscreenButton inline />
          <SoundButton inline />
          <button class="icon" aria-label="Verlassen" title="Verlassen" @click="leave">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" /></svg>
          </button>
        </div>
      </div>
    </main>

    <!-- Menu of the host. The preview stays visible above it, so each change shows at once. -->
    <div v-if="showSettings && isHost" class="sheet-back" @click.self="showSettings = false">
      <div class="sheet">
        <div class="templates">
          <span class="muted">Vorlage</span>
          <button v-for="t in TEMPLATES" :key="t" class="small" :class="{ on: t === template }" @click="chooseTemplate(t)">{{ TEMPLATE_NAMES[t] }}</button>
        </div>
        <div class="templates">
          <span class="muted">Elemente</span>
          <button v-for="k in ELEMENT_KEYS" :key="k" class="small" :class="{ on: elements[k] }" @click="toggleElement(k)">{{ ELEMENT_NAMES[k] }}</button>
        </div>
        <div class="templates">
          <span class="muted">Strecke</span>
          <span v-if="lobby?.plan.track">{{ lobby.plan.variant + 1 }}/{{ lobby.plan.variants }} · {{ preview?.name }} · {{ ((preview?.length ?? 0) / 10).toFixed(0) }} cm</span>
          <span v-else class="muted">keine</span>
          <button v-if="lobby && lobby.plan.variants > 1" class="small" @click="nextTrack">Andere Strecke</button>
        </div>
        <button class="small done" @click="showSettings = false">Fertig</button>
      </div>
    </div>

    <div v-if="pickGlider && me" class="sheet-back">
      <div class="sheet">
        <GliderPicker grid :selected="me.vehicle" :color="playerColor(me.color)" @choose="chooseGlider" />
        <button class="small done" @click="pickGlider = false">Schließen</button>
      </div>
    </div>
    <div v-if="showQr" class="qr-overlay" @click="showQr = false">
      <div class="qr-box"><QrCode :text="link" /></div>
      <div class="qr-code">Raum <strong>{{ st.code }}</strong></div>
      <div class="muted">Mit der Kamera scannen, dann „Beitreten“.</div>
      <div v-if="localOnly" class="qr-warn">Diese Adresse geht nur auf diesem Rechner. Öffne die Seite über die Netzwerk-Adresse, damit andere Geräte sie erreichen.</div>
      <button class="small">Schließen</button>
    </div>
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
  z-index: 1;
  inset: max(8px, env(safe-area-inset-top)) 28px max(8px, env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: 460px;
  margin: 0 auto;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.invite {
  white-space: nowrap;
}
.glider {
  margin-left: auto;
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  width: 84px;
  padding: 4px 6px;
  background: #0c1220;
}
.glider :deep(svg) {
  width: 72px;
  height: 36px;
}
.gname {
  font-size: 12px;
  white-space: nowrap;
}
.corner {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}
.corner :deep(.sound.inline),
.corner :deep(.full.inline),
.icon {
  width: 36px;
  height: 36px;
  padding: 7px;
  border-radius: 50%;
}
.icon svg {
  display: block;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.sheet-back {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: flex-end;
  background: rgba(5, 8, 15, 0.35);
}
.sheet {
  width: 100%;
  max-width: 520px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px max(14px, env(safe-area-inset-bottom));
  background: var(--panel);
  border-top: 1px solid var(--line);
  border-radius: 16px 16px 0 0;
  backdrop-filter: blur(6px);
}
.sheet .done {
  align-self: flex-end;
}
.qr-overlay {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 16px;
  background: rgba(5, 8, 15, 0.94);
  text-align: center;
}
.qr-box {
  width: min(78vw, 56vh, 360px);
  aspect-ratio: 1;
}
.qr-code {
  font-size: 18px;
  color: var(--muted);
}
.qr-code strong {
  font-size: 26px;
  letter-spacing: 0.2em;
  color: var(--text);
}
.qr-warn {
  max-width: 320px;
  color: #ffb347;
}
.room {
  font-size: 18px;
  color: var(--muted);
}
.room strong {
  font-size: 26px;
  letter-spacing: 0.2em;
  color: var(--text);
}
.me {
  display: flex;
  align-items: center;
  gap: 14px;
}
.big {
  font-size: 44px;
  font-weight: 800;
  line-height: 1;
  text-shadow: 0 0 24px currentColor;
}
.rename input {
  font: inherit;
  font-size: 17px;
  font-weight: 700;
  width: 12em;
  padding: 2px 6px;
  background: #0c1220;
  border: 1px solid var(--line);
  border-radius: 6px;
}
.pen {
  font-size: 13px;
  opacity: 0.6;
}
button.name {
  background: none;
  border: none;
  padding: 0;
  text-align: left;
}
.name {
  font-size: 17px;
  font-weight: 700;
}
.muted {
  color: var(--muted);
  font-size: 13px;
  margin: 0;
}
.preview {
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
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
.curb {
  fill: none;
  stroke: #f2f2f2;
  stroke-width: 2;
  pointer-events: none;
}
.curb.red {
  stroke: #e5484d;
  stroke-dasharray: 3 3;
}
.deck {
  fill: none;
  stroke: #c9d3e6;
  stroke-linecap: butt;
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
.templates {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.templates .on {
  border-color: var(--text);
  color: var(--text);
  font-weight: 700;
}
.trackinfo {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.actions .primary {
  flex: 1;
  min-width: 0;
  padding-inline: 8px;
  white-space: nowrap;
}
.actions .wait {
  flex: 1;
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

/* Arrows at the screen edges. Each edge turns the arrow to point outwards. */
.lobby.pad-top .content {
  top: max(40px, env(safe-area-inset-top));
}
.lobby.pad-bottom .content {
  bottom: max(40px, env(safe-area-inset-bottom));
}
.edge {
  pointer-events: none;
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
.edge .seam {
  font-size: 20px;
  font-weight: 800;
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
