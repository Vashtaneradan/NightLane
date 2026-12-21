<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { boundsOf, DEFAULT_ELEMENTS, ELEMENT_NAMES, MAX_NAME_LENGTH, nearestEdge, screenDirection, seamsOf, TEMPLATE_NAMES, TrackGeometry, trackScale, type PlayerInfo, type Template, type TrackDef, type TrackElements } from '@nightlane/shared';
import { playerColor, seamColor, seamName } from '../game/colors.ts';
import { deviceMmPerPx } from '../net/deviceScale.ts';
import type { Session } from '../net/session.ts';
import GliderIcon from './GliderIcon.vue';
import GliderPicker from './GliderPicker.vue';
import { VEHICLES } from '../game/vehicles.ts';
import QrCode from './QrCode.vue';
import FullscreenButton from './FullscreenButton.vue';
import SoundButton from './SoundButton.vue';
import LevelView from './LevelView.vue';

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

// Properties of the gliders (KONZEPT.md, section 8.9). Off: all gliders drive the same.
const gliderStats = computed(() => lobby.value?.gliderStats !== false);
function toggleGliderStats(): void {
  props.session.send({ t: 'gliderStats', on: !gliderStats.value });
}

// Connect mode (KONZEPT.md, section 6.5): two fingers, one on the edge of each device, at the same time.
const connecting = computed(() => lobby.value?.connecting === true);
const links = computed(() => lobby.value?.links ?? []);
/** Devices with a link to the others. Without links, none. */
const linkedCount = computed(() => (links.value.length === 0 ? 0 : line.value.length - (lobby.value?.plan.loose?.length ?? 0)));
function startConnect(): void {
  props.session.send({ t: 'connect', on: true });
}
function endConnect(): void {
  props.session.send({ t: 'connect', on: false });
}
function resetLinks(): void {
  if (window.confirm('Alle Verbindungen löschen?')) props.session.send({ t: 'connect', on: true, reset: true });
}
/** Own edges with a link, as screen edges now: the partner and its color. */
const linkedEdges = computed(() => {
  void viewport.value;
  const turned = props.session.turnedSinceChoice();
  const out = new Map<number, { name: string; color: string }>();
  for (const l of links.value) {
    const mine = l.a === st.you ? l.edgeA : l.b === st.you ? l.edgeB : null;
    if (mine === null) continue;
    const other = lobby.value?.players.find((p) => p.id === (l.a === st.you ? l.b : l.a));
    if (!other?.connected) continue;
    out.set((((mine - turned) % 4) + 4) % 4, { name: other.name, color: playerColor(other.color) });
  }
  return out;
});
/** cos and sin of a clockwise quarter turn on the screen. */
const TURN = [
  { c: 1, s: 0 },
  { c: 0, s: 1 },
  { c: -1, s: 0 },
  { c: 0, s: -1 },
] as const;
/** Inward direction of each screen edge (top, right, bottom, left). */
const INWARD = [
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
  { x: 1, y: 0 },
] as const;
/**
 * Rulers along the own edges that touch another device: a mark every 10 mm of
 * the world, a long mark every 50 mm. With the right scale on both devices,
 * the marks meet at the seam (KONZEPT.md, section 6.5).
 */
const rulers = computed(() => {
  void viewport.value;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const plan = lobby.value?.plan;
  const mine = plan?.tiles.find((t) => t.player === st.you);
  if (!connecting.value || !plan || !mine || !me.value) return null;
  const mm = me.value.mmPerPx;
  const { c, s } = TURN[rotation.value];
  const cx = mine.x + mine.w / 2;
  const cy = mine.y + mine.h / 2;
  const lines: { x1: number; y1: number; x2: number; y2: number; long: boolean }[] = [];
  for (const seam of seamsOf(plan.tiles)) {
    if (seam.a !== mine.tile && seam.b !== mine.tile) continue;
    const vertical = seam.x1 === seam.x2;
    const lo = vertical ? Math.min(seam.y1, seam.y2) : Math.min(seam.x1, seam.x2);
    const hi = vertical ? Math.max(seam.y1, seam.y2) : Math.max(seam.x1, seam.x2);
    for (let k = Math.ceil(lo / 10); k * 10 <= hi; k++) {
      const wx = vertical ? seam.x1 : k * 10;
      const wy = vertical ? k * 10 : seam.y1;
      const px = (wx - cx) / mm;
      const py = -(wy - cy) / mm;
      const x = Math.min(w, Math.max(0, px * c - py * s + w / 2));
      const y = Math.min(h, Math.max(0, px * s + py * c + h / 2));
      const n = INWARD[nearestEdge(x, y, w, h)];
      const long = k % 5 === 0;
      const len = long ? 36 : 20;
      lines.push({ x1: x, y1: y, x2: x + n.x * len, y2: y + n.y * len, long });
    }
  }
  return { w, h, lines };
});
/** Size of the track on this device, in percent of the device table. */
const sizePercent = computed(() => Math.round((deviceMmPerPx() / (me.value?.mmPerPx ?? deviceMmPerPx())) * 100));
/** Larger: a CSS pixel is less mm, so 1 mm has more pixels. */
function resize(larger: boolean | null): void {
  props.session.adjustScale(larger === null ? 0 : larger ? 1 / 1.02 : 1.02);
}
const tapNote = ref('');
const tapOk = ref(false);
const ripple = ref<{ x: number; y: number; key: number } | null>(null);
let tapTimer: ReturnType<typeof setTimeout> | null = null;
let tapAt = 0;
let linkIdAtTap = 0;
const maxLinkId = (): number => links.value.reduce((m, l) => Math.max(m, l.id), 0);
function onEdgeTap(ev: PointerEvent): void {
  props.session.edgeTap(ev.clientX, ev.clientY, ev.timeStamp);
  ripple.value = { x: ev.clientX, y: ev.clientY, key: ev.timeStamp };
  tapAt = performance.now();
  linkIdAtTap = maxLinkId();
  tapOk.value = false;
  tapNote.value = 'Warte auf das zweite Gerät …';
  if (tapTimer) clearTimeout(tapTimer);
  tapTimer = setTimeout(() => {
    if (!tapOk.value) tapNote.value = 'Nicht erkannt. Tippt beide gleichzeitig, je ein Finger auf jedes Gerät.';
  }, 1200);
}
// A new link with this device soon after the tap: the tap was paired.
watch(links, (list) => {
  if (performance.now() - tapAt > 2000) return;
  const mine = list.find((l) => l.id > linkIdAtTap && (l.a === st.you || l.b === st.you));
  if (!mine) return;
  const other = lobby.value?.players.find((p) => p.id === (mine.a === st.you ? mine.b : mine.a));
  tapOk.value = true;
  tapNote.value = `Verbunden mit ${other?.name ?? '?'} ✓`;
  navigator.vibrate?.(40);
});
onBeforeUnmount(() => {
  if (tapTimer) clearTimeout(tapTimer);
});

/** Kind of a track for the lobby, so two variants that look alike have different names. */
function trackKind(track: TrackDef): string {
  const kind = track.crossing ? (track.crossing.bridge ? 'Acht mit Brücke' : 'Acht mit Kreuzung') : 'Rundkurs';
  // A smaller track (KONZEPT.md, section 7.6) shows its zoom.
  const zoom = trackScale(track);
  return zoom < 1 ? `${kind} · ${Math.round(zoom * 100)} %` : kind;
}

/** Preview of the line: devices and track in world mm, seen from the host (KONZEPT.md, section 7.4). */
const preview = computed(() => {
  const plan = lobby.value?.plan;
  if (!plan || plan.tiles.length === 0) return null;
  const b = boundsOf(plan.tiles);
  const pad = 4;
  const tiles = plan.tiles.map((t) => {
    const player = lobby.value?.players.find((p) => p.id === t.player) ?? null;
    const loose = (plan.loose ?? []).includes(t.player);
    return { ...t, player, mine: t.player === st.you, chosen: links.value.length > 0 ? !loose : player?.tile === t.tile, loose };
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
  if (connecting.value) return;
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
// Volume matching of the devices (KONZEPT.md, section 8.10). A new measurement opens it on all devices.
const showLevel = ref(false);
// The choice stays open after a tap on a glider, so the player can try several gliders. "Fertig" or a tap outside closes it.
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
  <div class="lobby" :class="{ 'pad-top': edgeSides.has('top') && !connecting, 'pad-bottom': edgeSides.has('bottom') && !connecting, connecting }">
    <!-- Connect mode: the four screen edges are tap zones. A linked edge shows the partner. -->
    <template v-if="connecting">
      <div
        v-for="(e, i) in EDGES"
        :key="'z' + e"
        class="tapzone"
        :class="[e, { linked: linkedEdges.has(i) }]"
        :style="linkedEdges.has(i) ? { '--zone': linkedEdges.get(i)!.color } : undefined"
        @pointerdown.prevent="onEdgeTap"
      >
        <span v-if="linkedEdges.has(i)" class="zlabel">{{ linkedEdges.get(i)!.name }}</span>
      </div>
      <svg v-if="rulers" class="rulers" :viewBox="`0 0 ${rulers.w} ${rulers.h}`">
        <line v-for="(l, i) in rulers.lines" :key="i" :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2" :class="{ long: l.long }" />
      </svg>
      <div v-if="ripple" :key="ripple.key" class="ripple" :style="{ left: ripple.x + 'px', top: ripple.y + 'px' }" />
    </template>
    <!-- Control display at the screen edges (KONZEPT.md, section 6.2, step 5). The arrow "this side points up" comes back later. -->
    <!-- Both devices at one edge show the same color and letter, so it is clear which edges touch. -->
    <div v-for="n in connecting ? [] : neighbors" :key="n.dir" class="edge neighbor" :class="n.edge" :style="{ color: seamColor(n.i) }">
      <span class="arrow">↑</span>
      <span class="seam">{{ seamName(n.i) }}</span>
      <span class="label">{{ n.other.position! + 1 }} {{ n.other.name }}</span>
    </div>

    <main class="content">
      <div v-if="connecting" class="connect">
        <h2>Geräte verbinden</h2>
        <ol class="guide">
          <li>Legt die Geräte so hin, wie die Strecke liegen soll. Die Richtung ist egal.</li>
          <li>Wo zwei Geräte aneinanderliegen: tippt gleichzeitig mit je einem Finger auf beide leuchtenden Ränder, direkt nebeneinander.</li>
          <li>Die Striche am Rand sollen sich über die Kante treffen. Laufen sie auseinander, die Größe auf einem Gerät anpassen.</li>
          <li>Sind alle Geräte verbunden: „Fertig“.</li>
        </ol>
        <p class="status">
          <strong>{{ linkedCount }} von {{ line.length }}</strong> Geräten verbunden
          <span v-if="tapNote" class="note" :class="{ ok: tapOk }"> · {{ tapNote }}</span>
        </p>
        <div class="size">
          <span class="muted">Größe hier</span>
          <button class="small" aria-label="kleiner" @click="resize(false)">−</button>
          <button class="small" title="Zurück auf 100 %" @click="resize(null)">{{ sizePercent }} %</button>
          <button class="small" aria-label="größer" @click="resize(true)">+</button>
        </div>
      </div>
      <header v-if="!connecting">
        <div class="room">
          Raum <strong>{{ st.code }}</strong>
        </div>
        <button class="small invite" @click="showQr = true">Einladen</button>
      </header>

      <div v-if="me && !connecting" class="me">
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
          <div class="muted">{{ template === 'free' ? 'Geräte verbunden.' : 'Geräte aneinanderlegen, dann „Jetzt verbinden“.' }}</div>
        </div>
        <button class="glider" title="Gleiter wählen" @click="pickGlider = true">
          <GliderIcon :vehicle="me.vehicle" :color="playerColor(me.color)" />
          <span class="gname">{{ VEHICLES[me.vehicle]?.name }} <span class="pen">✎</span></span>
        </button>
      </div>

      <svg v-if="preview" class="preview" :viewBox="preview.viewBox">
          <g transform="scale(1 -1)">
            <g v-for="t in preview.tiles" :key="t.tile" class="ptile" :class="{ loose: t.loose }" @click="choose(t.tile)">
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
      <div v-if="!connecting" class="trackinfo">
        <span class="muted">
          {{ TEMPLATE_NAMES[template] }}<template v-if="lobby?.plan.track"> · {{ preview?.name }} · {{ ((preview?.length ?? 0) / 10).toFixed(0) }} cm</template>
        </span>
        <span class="tools">
          <button class="small" title="Geräte an den Kanten verbinden" @click="startConnect">Jetzt verbinden</button>
          <button v-if="isHost" class="small settings" title="Strecke einstellen" @click="showSettings = true">⚙ Strecke</button>
        </span>
      </div>
      <p v-if="lobby && !lobby.plan.ok && !connecting" class="warn">{{ lobby.plan.reason }}</p>

      <div v-if="connecting" class="actions">
        <button class="small" :disabled="links.length === 0" @click="resetLinks">Neu anfangen</button>
        <button class="primary" @click="endConnect">Fertig</button>
      </div>
      <div v-else class="actions">
        <button v-if="isHost" class="primary" :disabled="!lobby?.plan.ok" @click="start">Rennen starten</button>
        <p v-else class="muted wait">Der Host startet das Rennen.</p>
        <div class="corner">
          <FullscreenButton inline />
          <SoundButton inline />
          <button class="icon" aria-label="Lautstärke angleichen" title="Lautstärke angleichen" @click="showLevel = true">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 20V9M12 20V5M18 20V12" /><path class="target" d="M3 12h18" /></svg>
          </button>
          <button class="icon" aria-label="Verlassen" title="Verlassen" @click="leave">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" /></svg>
          </button>
        </div>
      </div>
    </main>

    <!-- Menu of the host. The preview stays visible above it, so each change shows at once. A tap outside closes it. -->
    <div v-if="showSettings && isHost" class="sheet-back" @click.self="showSettings = false">
      <div class="sheet">
        <div class="sheet-head">
          <span class="muted">Strecke einstellen</span>
          <button class="small done" @click="showSettings = false">Fertig</button>
        </div>
        <div class="templates">
          <span class="muted">Elemente</span>
          <button v-for="k in ELEMENT_KEYS" :key="k" class="small" :class="{ on: elements[k] }" @click="toggleElement(k)">{{ ELEMENT_NAMES[k] }}</button>
        </div>
        <div class="templates">
          <span class="muted">Gleiter</span>
          <button class="small" :class="{ on: gliderStats }" title="Eigene Werte für jeden Gleiter" @click="toggleGliderStats">Eigenschaften</button>
        </div>
        <div class="templates">
          <span class="muted">Strecke</span>
          <span v-if="lobby?.plan.track">{{ lobby.plan.variant + 1 }}/{{ lobby.plan.variants }} · {{ preview?.name }} · {{ ((preview?.length ?? 0) / 10).toFixed(0) }} cm</span>
          <span v-else class="muted">keine</span>
          <button v-if="lobby && lobby.plan.variants > 1" class="small" @click="nextTrack">Andere Strecke</button>
        </div>
      </div>
    </div>

    <!-- The choice stays open after a tap on a glider. "Fertig" or a tap outside closes it. -->
    <div v-if="pickGlider && me" class="sheet-back" @click.self="pickGlider = false">
      <div class="sheet wide">
        <div class="sheet-head">
          <span class="muted head-title">Gleiter wählen</span>
          <button class="small done" @click="pickGlider = false">Fertig</button>
        </div>
        <GliderPicker :selected="me.vehicle" :color="playerColor(me.color)" :stats="gliderStats" @choose="chooseGlider" />
      </div>
    </div>
    <LevelView v-model:open="showLevel" :session="session" />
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
.icon svg .target {
  stroke: var(--good);
  stroke-width: 1.6;
  stroke-dasharray: 2 2.5;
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
  /* Never higher than the screen: the button is at the top, the rest can scroll. */
  max-height: calc(100% - max(16px, env(safe-area-inset-top)));
  overflow-y: auto;
  padding: 14px 16px max(20px, calc(env(safe-area-inset-bottom) + 12px));
  background: var(--panel);
  border-top: 1px solid var(--line);
  border-radius: 16px 16px 0 0;
  backdrop-filter: blur(6px);
}
.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.head-title {
  letter-spacing: 0.14em;
  text-transform: uppercase;
}
/* Phone across: the glider choice puts its tile and its buttons side by side. */
@media (orientation: landscape) and (max-height: 560px) {
  .sheet.wide {
    max-width: 820px;
  }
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
/* Narrow phones: the start button and the four round buttons in one row. */
@media (max-width: 380px) {
  .actions .primary {
    font-size: 16px;
  }
  .corner {
    gap: 4px;
  }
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

/* Connect mode: glowing tap zones at the four screen edges. */
.lobby.connecting .content {
  inset: 40px 36px;
  pointer-events: none;
}
.lobby.connecting .content button {
  pointer-events: auto;
}
.tapzone {
  --zone: #56b4e9;
  position: absolute;
  z-index: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  touch-action: none;
  animation: glow 1.4s ease-in-out infinite alternate;
}
.tapzone.top,
.tapzone.bottom {
  left: 0;
  right: 0;
  height: 76px;
}
.tapzone.left,
.tapzone.right {
  top: 0;
  bottom: 0;
  width: 76px;
}
.tapzone.top {
  top: 0;
  background: linear-gradient(to bottom, var(--zone), transparent);
}
.tapzone.bottom {
  bottom: 0;
  background: linear-gradient(to top, var(--zone), transparent);
}
.tapzone.left {
  left: 0;
  background: linear-gradient(to right, var(--zone), transparent);
}
.tapzone.right {
  right: 0;
  background: linear-gradient(to left, var(--zone), transparent);
}
.tapzone.linked {
  animation: none;
  opacity: 0.6;
}
.rulers {
  position: absolute;
  inset: 0;
  z-index: 2;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.rulers line {
  stroke: #e8eefc;
  stroke-width: 2;
}
.rulers line.long {
  stroke-width: 3;
}
.size {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
}
.size .muted {
  margin-right: auto;
}
.size button {
  white-space: nowrap;
  min-width: 40px;
}
.zlabel {
  font-size: 12px;
  font-weight: 700;
  color: #05080f;
  background: var(--zone);
  border-radius: 8px;
  padding: 1px 8px;
  white-space: nowrap;
  pointer-events: none;
}
.tapzone.left .zlabel {
  transform: rotate(-90deg);
}
.tapzone.right .zlabel {
  transform: rotate(90deg);
}
.tapzone.bottom .zlabel {
  transform: rotate(180deg);
}
@keyframes glow {
  from {
    opacity: 0.35;
  }
  to {
    opacity: 0.85;
  }
}
.ripple {
  position: absolute;
  z-index: 4;
  width: 64px;
  height: 64px;
  margin: -32px 0 0 -32px;
  border: 3px solid #e8eefc;
  border-radius: 50%;
  pointer-events: none;
  animation: ripple 0.6s ease-out forwards;
}
@keyframes ripple {
  from {
    transform: scale(0.3);
    opacity: 1;
  }
  to {
    transform: scale(1.4);
    opacity: 0;
  }
}
.connect h2 {
  margin: 0;
  font-size: 18px;
}
.guide {
  margin: 4px 0 0;
  padding-left: 18px;
  font-size: 13px;
  color: var(--muted);
}
.guide li + li {
  margin-top: 2px;
}
.status {
  margin: 6px 0 0;
  font-size: 13px;
}
.status .note {
  color: #f0a020;
}
.status .note.ok {
  color: #3ecf8e;
}
.ptile.loose rect {
  opacity: 0.5;
}
.tools {
  display: flex;
  gap: 6px;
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
