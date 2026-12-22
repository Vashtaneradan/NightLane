<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { DEFAULT_ELEMENTS, DEFAULT_LAPS, MAX_DEVICES, MAX_NAME_LENGTH, nearestEdge, seamsOf, type PlayerInfo, type TrackElements } from '@nightlane/shared';
import { playerColor, playerColorAlpha } from '../game/colors.ts';
import { EDGES, edgeSpans } from '../game/lobbyMap.ts';
import { deviceMmPerPx } from '../net/deviceScale.ts';
import { knowsSwipe, rememberSwipe, type Session } from '../net/session.ts';
import CloseButton from './CloseButton.vue';
import GliderIcon from './GliderIcon.vue';
import GliderPicker from './GliderPicker.vue';
import GuideView from './GuideView.vue';
import LapPicker from './LapPicker.vue';
import LevelView from './LevelView.vue';
import LobbyMap from './LobbyMap.vue';
import LobbyMenu from './LobbyMenu.vue';
import QrCode from './QrCode.vue';
import { useSwipe } from './swipe.ts';
import TrackSettings from './TrackSettings.vue';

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
const host = computed(() => lobby.value?.players.find((p) => p.host) ?? null);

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

/** The devices next to this one, each with its part of the screen edge. */
const neighbors = computed(() => {
  const plan = lobby.value?.plan;
  const mine = plan?.tiles.find((t) => t.player === st.you);
  if (!plan || !mine) return [];
  return edgeSpans(plan.tiles, mine.tile, rotation.value).flatMap((span) => {
    const other = lobby.value?.players.find((p) => p.id === plan.tiles.find((t) => t.tile === span.tile)?.player);
    return other ? [{ ...span, other }] : [];
  });
});
/** Place and color of a neighbor along its edge. */
function spanStyle(n: { edge: string; from: number; to: number; other: PlayerInfo }): Record<string, string> {
  const across = n.edge === 'top' || n.edge === 'bottom';
  const start = `${(n.from * 100).toFixed(2)}%`;
  const end = `${((1 - n.to) * 100).toFixed(2)}%`;
  return {
    '--c': playerColor(n.other.color),
    '--glow': playerColorAlpha(n.other.color, 0.4),
    ...(across ? { left: start, right: end } : { top: start, bottom: end }),
  };
}
const edgeSides = computed(() => new Set(neighbors.value.map((n) => n.edge)));
// Track elements that the host can switch on and off (KONZEPT.md, section 7.5).
const elements = computed<TrackElements>(() => lobby.value?.elements ?? { ...DEFAULT_ELEMENTS });
function toggleElement(key: keyof TrackElements): void {
  props.session.send({ t: 'elements', elements: { [key]: !elements.value[key] } });
}
// Number of laps, next to the map.
const laps = computed(() => lobby.value?.laps ?? DEFAULT_LAPS);
function chooseLaps(n: number): void {
  props.session.send({ t: 'laps', laps: n });
}

// Connect mode (KONZEPT.md, section 6.5): two fingers, one on the edge of each device, at the same time.
const connecting = computed(() => lobby.value?.connecting === true);
const links = computed(() => lobby.value?.links ?? []);
/** Devices with a link to the others. Without links, none. */
const linkedCount = computed(() => (links.value.length === 0 ? 0 : line.value.length - (lobby.value?.plan.loose?.length ?? 0)));
/** Some devices have no link yet: the lobby shows "Jetzt verbinden". One device alone needs no link. */
const needsLinks = computed(() => line.value.length > 1 && linkedCount.value < line.value.length);
function startConnect(): void {
  props.session.send({ t: 'connect', on: true });
}
function endConnect(): void {
  props.session.send({ t: 'connect', on: false });
}
function resetLinks(): void {
  if (window.confirm('Alle Verbindungen löschen?')) props.session.send({ t: 'connect', on: true, reset: true });
}
/** Partners at each own edge with a link, as screen edges now. Two partners at one edge share it. */
const linkedEdges = computed(() => {
  void viewport.value;
  const turned = props.session.turnedSinceChoice();
  return EDGES.map((edge, i) =>
    links.value.flatMap((l) => {
      const mine = l.a === st.you ? l.edgeA : l.b === st.you ? l.edgeB : null;
      if (mine === null || (((mine - turned) % 4) + 4) % 4 !== i) return [];
      const other = lobby.value?.players.find((p) => p.id === (l.a === st.you ? l.b : l.a));
      if (!other?.connected) return [];
      const span = neighbors.value.find((n) => n.edge === edge && n.other.id === other.id);
      return [{ edge, from: span?.from ?? 0, to: span?.to ?? 1, other }];
    }),
  );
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

// The own name can change in the lobby. The field is at the top of the screen, where no keyboard covers it.
const editing = ref(false);
const draft = ref('');
const nameInput = ref<HTMLInputElement | null>(null);
async function editName(): Promise<void> {
  draft.value = me.value?.name ?? '';
  editing.value = true;
  await nextTick();
  nameInput.value?.focus();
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
// Menu behind the three dots. A choice that opens something else closes it.
const showMenu = ref(false);
function fromMenu(action: () => void): void {
  showMenu.value = false;
  action();
}
// "Strecke einstellen": the host opens it with the pen on the map, next to the difficulty (KONZEPT.md, section 7.5).
const showSettings = ref(false);
const settingsOpen = computed(() => showSettings.value && isHost.value);
// The connect mode has no menus. Without this, an open menu comes back after it.
watch(connecting, () => {
  showMenu.value = false;
  showSettings.value = false;
});
// A tap on the card with the own glider opens the list of all gliders.
const pickGlider = ref(false);
// "Anleitung": how the game works.
const showGuide = ref(false);
// Volume matching of the devices (KONZEPT.md, section 8.10). A new measurement opens it on all devices.
const showLevel = ref(false);
// The choice stays open after a tap on a glider, so the player can try several gliders. The X or a tap outside closes it.
function chooseGlider(v: number): void {
  props.session.chooseVehicle(v);
}
function leave(): void {
  if (window.confirm('Raum verlassen?')) emit('leave');
}
const localOnly = computed(() => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname));

// The host swipes through the tracks that fit. Without links, "Jetzt verbinden" comes first.
const plan = computed(() => lobby.value?.plan ?? null);
const canStep = computed(() => isHost.value && plan.value !== null && plan.value.ok && plan.value.variants > 1);
const canSwipe = computed(() => canStep.value && !needsLinks.value && !connecting.value);
function stepTrack(back: boolean): void {
  props.session.send({ t: 'track', back });
}
const swipe = useSwipe(
  () => canSwipe.value,
  (back) => {
    swipeHint.value = false;
    rememberSwipe();
    stepTrack(back);
  },
);
const { style: swipeStyle, animated } = swipe;
// Until the first swipe on this device, the map moves a little to the side, and a line of text tells what to do.
const swipeHint = ref(!knowsSwipe());
const withMouse = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
// On a computer, the arrow keys do the same as a swipe. An open menu has the keys for itself.
function onKey(ev: KeyboardEvent): void {
  if ((ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
  if (!canSwipe.value || showMenu.value || showSettings.value || pickGlider.value || editing.value || showGuide.value || showLevel.value || showQr.value) return;
  ev.preventDefault();
  swipe.go(ev.key === 'ArrowLeft');
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
watch(() => plan.value?.variant, swipe.arrived);
</script>

<template>
  <div class="lobby" :class="{ 'at-top': edgeSides.has('top'), 'at-bottom': edgeSides.has('bottom'), connecting }">
    <!-- Connect mode: the four screen edges are tap zones. The linked part of an edge shows the partner. -->
    <template v-if="connecting">
      <div v-for="(e, i) in EDGES" :key="e" class="tapzone" :class="[e, { linked: linkedEdges[i]!.length > 0 }]" @pointerdown.prevent="onEdgeTap">
        <div v-for="p in linkedEdges[i]" :key="p.other.id" class="partner" :style="spanStyle(p)">
          <span class="zlabel">{{ p.other.name }}</span>
        </div>
      </div>
      <svg v-if="rulers" class="rulers" :viewBox="`0 0 ${rulers.w} ${rulers.h}`">
        <line v-for="(l, i) in rulers.lines" :key="i" :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2" :class="{ long: l.long }" />
      </svg>
      <div v-if="ripple" :key="ripple.key" class="ripple" :style="{ left: ripple.x + 'px', top: ripple.y + 'px' }" />
    </template>
    <!-- Who lies next to this device (KONZEPT.md, section 6.2, step 5). Two devices at one edge share it. -->
    <template v-else>
      <div v-for="n in neighbors" :key="n.other.id" class="strip" :class="n.edge" :style="spanStyle(n)">
        <span>{{ n.other.name }}</span>
      </div>
    </template>

    <main v-if="connecting" class="content">
      <div class="connect">
        <div class="connect-head">
          <h2>Geräte verbinden</h2>
          <CloseButton label="Verbinden beenden" @click="endConnect" />
        </div>
        <ol class="guide">
          <li>Legt die Geräte so hin, wie die Strecke liegen soll. Die Richtung ist egal.</li>
          <li>Wo zwei Geräte aneinanderliegen: tippt gleichzeitig mit je einem Finger auf beide leuchtenden Ränder, direkt nebeneinander.</li>
          <li>Die Striche am Rand sollen sich über die Kante treffen. Laufen sie auseinander, die Größe auf einem Gerät anpassen.</li>
          <li>Sind alle Geräte verbunden: oben auf das X tippen.</li>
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
      <LobbyMap v-if="lobby" class="grow" :plan="lobby.plan" :players="lobby.players" :you="st.you" :linked="links.length > 0" />
      <div class="actions">
        <button class="small" :disabled="links.length === 0" @click="resetLinks">Neu anfangen</button>
      </div>
    </main>

    <main v-else class="content">
      <header>
        <div class="room">
          Raum <strong>{{ st.code }}</strong>
        </div>
        <button v-if="line.length < MAX_DEVICES" class="accent invite" @click="showQr = true">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.6" /><path d="M2.8 20c0-3.6 2.7-6 6.2-6s6.2 2.4 6.2 6M19 7v7M15.5 10.5h7" /></svg>
          Einladen
        </button>
        <div class="more">
          <button aria-label="Menü" title="Menü" :aria-expanded="showMenu" @click="showMenu = !showMenu">
            <svg class="icon dots3" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
          </button>
          <LobbyMenu
            v-if="showMenu"
            :reconnect="line.length > 1 && !needsLinks"
            @close="showMenu = false"
            @connect="fromMenu(startConnect)"
            @guide="fromMenu(() => (showGuide = true))"
            @level="fromMenu(() => (showLevel = true))"
            @leave="fromMenu(leave)"
          />
        </div>
      </header>

      <section class="stage" :class="{ swipes: canSwipe, hinted: canSwipe && swipeHint }" v-on="swipe.on" @click.capture="swipe.click">
        <div class="table">
          <LobbyMap
            v-if="lobby"
            class="grow"
            :class="{ animated }"
            :style="swipeStyle"
            :plan="lobby.plan"
            :players="lobby.players"
            :you="st.you"
            :linked="links.length > 0"
            :editable="isHost"
            @choose="choose"
            @edit="showSettings = true"
          />
          <LapPicker :laps="laps" :editable="isHost" @choose="chooseLaps" />
        </div>
        <div v-if="canSwipe && plan" class="dots" role="img" :aria-label="`Strecke ${plan.variant + 1} von ${plan.variants}`">
          <i v-for="k in plan.variants" :key="k" :class="{ on: k === plan.variant + 1 }" />
        </div>
        <p v-if="canSwipe && swipeHint" class="swipe-hint">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14.5V4.6a1.6 1.6 0 0 1 3.2 0V11l5.2 1.1a2 2 0 0 1 1.6 2.3L18 21h-7.5l-4.9-6a1.5 1.5 0 0 1 2.3-1.9z" /></svg>
          {{ withMouse ? 'Karte ziehen oder ← → für andere Strecken' : 'Wischen für andere Strecken' }}
        </p>
        <p v-if="plan && !plan.ok" class="warn">{{ plan.reason }}</p>
        <p v-else-if="needsLinks" class="hint">Handys aneinanderlegen, dann verbinden.</p>
      </section>

      <div class="panel">
        <button v-if="needsLinks" class="accent join" @click="startConnect">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4H4v16h3M17 4h3v16h-3M8 12h8M10 9.5L7.5 12l2.5 2.5M14 9.5l2.5 2.5-2.5 2.5" /></svg>
          Jetzt verbinden
        </button>
        <!-- The whole card opens the gliders. The name on top of it is its own button. -->
        <div v-if="me" class="card" :style="{ '--c': playerColor(me.color), '--bg': playerColorAlpha(me.color, 0.14), '--ring': playerColorAlpha(me.color, 0.75), '--soft': playerColorAlpha(me.color, 0.24) }">
          <button class="cover" aria-label="Gleiter wechseln" title="Gleiter wechseln" @click="pickGlider = true" />
          <GliderIcon :vehicle="me.vehicle" :color="playerColor(me.color)" />
          <div class="mine">
            <button class="name" title="Namen ändern" @click="editName">
              <span>{{ me.name }}</span>
              <svg class="icon" viewBox="0 0 24 24" role="img" aria-label="Namen ändern"><path d="M4 20l1-4L16 5l3 3L8 19z" /></svg>
            </button>
            <span class="change">Gleiter wechseln</span>
          </div>
          <span class="swap"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h14l-4-4M20 15H6l4 4" /></svg></span>
        </div>
        <button v-if="isHost" class="primary" :disabled="!plan?.ok" @click="start">Rennen starten</button>
        <p v-else class="wait">
          <span class="pulse" :style="{ color: host ? playerColor(host.color) : undefined }"><i /><i /><i /></span>
          <span><strong :style="{ color: host ? playerColor(host.color) : undefined }">{{ host?.name ?? 'Der Host' }}</strong> startet das Rennen</span>
        </p>
      </div>
    </main>

    <!-- "Strecke einstellen" of the host, over the lobby. The map keeps its size. The X or a tap outside closes it. -->
    <div v-if="settingsOpen" class="sheet-back side" @click.self="showSettings = false">
      <div class="sheet">
        <TrackSettings :elements="elements" @toggle="toggleElement" @close="showSettings = false" />
        <!-- Without links, a swipe over the map does nothing. -->
        <div v-if="canStep && !canSwipe && plan" class="other">
          <span class="muted">Strecke {{ plan.variant + 1 }} von {{ plan.variants }}</span>
          <button class="small" @click="stepTrack(false)">Andere Strecke</button>
        </div>
      </div>
    </div>

    <!-- The choice stays open after a tap on a glider. The X or a tap outside closes it. -->
    <div v-if="pickGlider && me" class="sheet-back" @click.self="pickGlider = false">
      <div class="sheet wide">
        <div class="sheet-head">
          <span class="muted head-title">Gleiter wählen</span>
          <CloseButton @click="pickGlider = false" />
        </div>
        <GliderPicker :selected="me.vehicle" :color="playerColor(me.color)" @choose="chooseGlider" />
      </div>
    </div>

    <div v-if="editing && me" class="sheet-back top" @click.self="saveName">
      <form class="sheet rename" @submit.prevent="saveName">
        <label class="muted" for="lobby-name">Dein Name</label>
        <div class="rename-row">
          <input id="lobby-name" ref="nameInput" v-model="draft" :maxlength="MAX_NAME_LENGTH" autocomplete="nickname" enterkeyhint="done" :style="{ color: playerColor(me.color) }" />
          <CloseButton label="Namen übernehmen" />
        </div>
      </form>
    </div>

    <GuideView v-if="showGuide && me" :laps="laps" :vehicle="me.vehicle" :color="playerColor(me.color)" @close="showGuide = false" />
    <LevelView v-model:open="showLevel" :session="session" />
    <div v-if="showQr" class="qr-overlay" @click="showQr = false">
      <div class="qr-box"><QrCode :text="link" /></div>
      <div class="qr-code">Raum <strong>{{ st.code }}</strong></div>
      <div class="muted">Mit der Kamera scannen, dann geht es direkt in die Lobby.</div>
      <div v-if="localOnly" class="qr-warn">Diese Adresse geht nur auf diesem Rechner. Öffne die Seite über die Netzwerk-Adresse, damit andere Geräte sie erreichen.</div>
      <CloseButton class="qr-close" />
    </div>
  </div>
</template>

<style scoped>
.lobby {
  --accent: #3fe6d8;
  position: fixed;
  inset: 0;
  overflow: hidden;
}
.content {
  position: absolute;
  z-index: 2;
  inset: max(12px, env(safe-area-inset-top)) max(22px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(22px, env(safe-area-inset-left));
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 560px;
  margin: 0 auto;
}
/* Space for the name of a neighbor at the edge. */
.lobby.at-top .content {
  top: calc(env(safe-area-inset-top) + 24px);
}
.lobby.at-bottom .content {
  bottom: calc(env(safe-area-inset-bottom) + 26px);
}
.grow {
  flex: 1 1 0;
}
button {
  font: inherit;
  color: var(--text);
  background: #16203a;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 14px;
  cursor: pointer;
}
button.primary {
  flex: none;
  min-height: 52px;
  border: none;
  border-radius: 14px;
  background: var(--accent);
  color: #04211f;
  font-size: 18px;
  font-weight: 700;
}
button.accent {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border-color: var(--accent);
  border-radius: 12px;
  background: rgba(63, 230, 216, 0.09);
  color: var(--accent);
  font-weight: 600;
  white-space: nowrap;
}
button.small {
  font-size: 13px;
  padding: 6px 10px;
}
button:disabled {
  opacity: 0.45;
  cursor: default;
}
.icon {
  display: block;
  flex: none;
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.muted {
  color: var(--muted);
  font-size: 13px;
  margin: 0;
}

/* Top row: room, invite, menu. */
header {
  display: flex;
  align-items: center;
  gap: 2px;
  min-height: 44px;
}
.room {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-right: auto;
  font-size: 14px;
  color: var(--muted);
}
.room strong {
  font-size: 26px;
  line-height: 1;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: var(--text);
}
.invite {
  height: 44px;
  font-size: 15px;
}
.more {
  position: relative;
  margin-right: -10px;
}
.more > button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: none;
  background: none;
}
.dots3 {
  width: 24px;
  height: 24px;
  fill: currentColor;
  stroke: none;
}

/* Very narrow phones: room, invite and menu still fit in one row. */
@media (max-width: 345px) {
  .room {
    gap: 5px;
  }
  .room strong {
    font-size: 22px;
    letter-spacing: 0.06em;
  }
  .invite {
    padding-inline: 10px;
  }
}

/* Map with the number of laps. */
.stage {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
/* A swipe goes to the next track. The browser must not take it. */
.stage.swipes {
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  cursor: grab;
}
.stage.swipes:active {
  cursor: grabbing;
}
/* The map moves a little to the side and back: there is more to see. The finger below it moves too. */
.hinted .grow,
.swipe-hint .icon {
  --out: -22px;
  --over: 9px;
  animation: nudge 4.5s ease-in-out 1s infinite;
}
.swipe-hint .icon {
  --out: -12px;
  --over: 3px;
}
@keyframes nudge {
  0%,
  26%,
  100% {
    translate: 0;
  }
  8% {
    translate: var(--out);
  }
  17% {
    translate: var(--over);
  }
}
.animated {
  transition:
    transform 0.12s ease-out,
    opacity 0.12s ease-out;
}
@media (prefers-reduced-motion: reduce) {
  .animated {
    transition: none;
  }
  .hinted .grow,
  .swipe-hint .icon {
    animation: none;
  }
}
.table {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: stretch;
  gap: 8px;
}
.dots {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 16px;
}
.dots i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #46536f;
}
.dots i.on {
  width: 9px;
  height: 9px;
  background: var(--accent);
}
.swipe-hint {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin: 0;
  font-size: 14px;
  color: #c3cde3;
}
.hint,
.warn {
  margin: 0;
  font-size: 14px;
  text-align: center;
  color: #c3cde3;
}
.warn {
  color: #f0a020;
}

/* Own glider, name and start. */
.panel {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.join {
  min-height: 48px;
  font-size: 16px;
}
.card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 72px;
  padding: 0 12px;
  border: 1.5px solid var(--ring);
  border-radius: 16px;
  background: var(--bg);
}
.card .cover {
  position: absolute;
  inset: 0;
  padding: 0;
  border: none;
  border-radius: inherit;
  background: none;
}
.card > .glider {
  flex: none;
  width: 76px;
  height: 38px;
  filter: drop-shadow(0 0 6px var(--ring));
  pointer-events: none;
}
.mine {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  pointer-events: none;
}
.mine .name {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  min-height: 38px;
  margin: 0 0 -4px -8px;
  padding: 4px 8px;
  border: none;
  background: none;
  color: var(--c);
  font-size: 18px;
  font-weight: 700;
  line-height: 1.2;
  pointer-events: auto;
}
.mine .name span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mine .name .icon {
  width: 17px;
  height: 17px;
  color: var(--text);
  opacity: 0.8;
}
.change {
  margin-bottom: 8px;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
}
.swap {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--soft);
  pointer-events: none;
}
.wait {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 52px;
  margin: 0;
  font-size: 16px;
  color: #c3cde3;
}
.pulse {
  display: flex;
  gap: 5px;
}
.pulse i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  animation: pulse 1.2s ease-in-out infinite alternate;
}
.pulse i:nth-child(2) {
  animation-delay: 0.25s;
}
.pulse i:nth-child(3) {
  animation-delay: 0.5s;
}
@keyframes pulse {
  from {
    opacity: 1;
  }
  to {
    opacity: 0.25;
  }
}

/* Phone across: the map on the left, all else on the right. */
@media (orientation: landscape) and (max-height: 560px) {
  .lobby:not(.connecting) .content {
    display: grid;
    grid-template: auto minmax(0, 1fr) / minmax(0, 1fr) 268px;
    gap: 12px 20px;
    max-width: 900px;
  }
  .stage {
    grid-area: 1 / 1 / 3 / 2;
  }
  header {
    flex-wrap: wrap;
    row-gap: 10px;
  }
  .invite {
    order: 1;
    flex: 1 0 100%;
  }
  .panel {
    justify-content: flex-end;
  }
  .card {
    gap: 10px;
    padding: 0 10px;
  }
  .card > .glider {
    width: 64px;
    height: 32px;
  }
}

/* Neighbors at the screen edges. */
.strip {
  position: absolute;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.strip.top,
.strip.bottom {
  height: 14px;
}
.strip.left,
.strip.right {
  width: 14px;
  flex-direction: column;
}
.strip.top {
  top: 0;
  align-items: flex-start;
  border-top: 5px solid var(--c);
  background: linear-gradient(to bottom, var(--glow), transparent);
}
.strip.bottom {
  bottom: 0;
  align-items: flex-end;
  border-bottom: 5px solid var(--c);
  background: linear-gradient(to top, var(--glow), transparent);
}
.strip.left {
  left: 0;
  align-items: flex-start;
  border-left: 5px solid var(--c);
  background: linear-gradient(to right, var(--glow), transparent);
}
.strip.right {
  right: 0;
  align-items: flex-end;
  border-right: 5px solid var(--c);
  background: linear-gradient(to left, var(--glow), transparent);
}
.strip span {
  flex: none;
  max-width: 100%;
  overflow: hidden;
  padding: 0 9px;
  font-size: 12px;
  font-weight: 700;
  line-height: 18px;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #05080f;
  background: var(--c);
}
.strip.top span {
  margin-top: calc(env(safe-area-inset-top) - 5px);
  border-radius: 0 0 8px 8px;
}
.strip.bottom span {
  margin-bottom: calc(env(safe-area-inset-bottom) - 5px);
  border-radius: 8px 8px 0 0;
}
/* The names at the sides read from the inside of the table: turned like the edge. */
.strip.left span,
.strip.right span {
  max-width: none;
  max-height: 100%;
  padding: 9px 0;
  writing-mode: vertical-rl;
}
.strip.right span {
  margin-right: calc(env(safe-area-inset-right) - 5px);
  border-radius: 8px 0 0 8px;
}
.strip.left span {
  margin-left: calc(env(safe-area-inset-left) - 5px);
  border-radius: 8px 0 0 8px;
  transform: rotate(180deg);
}

/* Menus from the bottom, and the name from the top. */
.sheet-back {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: flex-end;
  background: rgba(5, 8, 15, 0.35);
}
.sheet-back.top {
  align-items: flex-start;
  background: rgba(5, 8, 15, 0.7);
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
  background: rgba(10, 15, 28, 0.96);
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
.sheet.rename {
  padding: calc(env(safe-area-inset-top) + 16px) 16px 18px;
  background: #0e1524;
  border: none;
  border-bottom: 1px solid var(--line);
  border-radius: 0 0 16px 16px;
}
.rename-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.rename input {
  flex: 1;
  min-width: 0;
  height: 48px;
  padding: 0 14px;
  font: inherit;
  font-size: 20px;
  font-weight: 700;
  background: #05080f;
  border: 1px solid var(--line);
  border-radius: 12px;
  -webkit-user-select: text;
  user-select: text;
}
.other {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
/* Phone across: the glider choice puts its tile and its buttons side by side. */
@media (orientation: landscape) and (max-height: 560px) {
  .sheet.wide {
    max-width: 820px;
  }
  /* "Strecke einstellen" comes from the right side, so the map on the left stays visible. */
  .sheet-back.side {
    align-items: stretch;
    justify-content: flex-end;
  }
  .side .sheet {
    width: calc(308px + env(safe-area-inset-right));
    max-height: none;
    margin: 0;
    padding: max(12px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) 16px;
    border-top: none;
    border-left: 1px solid var(--line);
    border-radius: 16px 0 0 16px;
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
.qr-close {
  position: absolute;
  top: max(14px, env(safe-area-inset-top));
  right: max(16px, env(safe-area-inset-right));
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

/* Connect mode: glowing tap zones at the four screen edges. */
.lobby.connecting .content {
  inset: 40px 36px;
  gap: 8px;
  max-width: 460px;
  pointer-events: none;
}
.lobby.connecting .content button {
  pointer-events: auto;
}
.actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.actions .primary {
  flex: 1;
}
.tapzone {
  position: absolute;
  z-index: 0;
  touch-action: none;
}
.tapzone::before {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(var(--in), #56b4e9, transparent);
  animation: glow 1.4s ease-in-out infinite alternate;
}
/* An edge with a partner still takes taps, for a second device at the same edge. */
.tapzone.linked::before {
  animation: none;
  opacity: 0.45;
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
  --in: to bottom;
  top: 0;
}
.tapzone.bottom {
  --in: to top;
  bottom: 0;
}
.tapzone.left {
  --in: to right;
  left: 0;
}
.tapzone.right {
  --in: to left;
  right: 0;
}
.partner {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.partner::before {
  content: '';
  position: absolute;
  inset: 0;
  opacity: 0.6;
  background: linear-gradient(var(--in), var(--c), transparent);
}
.tapzone.top .partner,
.tapzone.bottom .partner {
  top: 0;
  bottom: 0;
}
.tapzone.left .partner,
.tapzone.right .partner {
  left: 0;
  right: 0;
}
.zlabel {
  position: relative;
  font-size: 12px;
  font-weight: 700;
  color: #05080f;
  background: var(--c);
  border-radius: 8px;
  padding: 1px 8px;
  white-space: nowrap;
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
.rulers {
  position: absolute;
  inset: 0;
  z-index: 3;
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
.connect-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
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
@media (prefers-reduced-motion: reduce) {
  .pulse i,
  .tapzone::before {
    animation: none;
  }
}
</style>
