<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { screenDirection, type PlayerInfo } from '@nightlane/shared';
import { playerColor } from '../game/colors.ts';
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

/** Tiles of the template "Eine Linie": one for each connected device. */
const tiles = computed(() =>
  line.value.map((p, i) => {
    const turned = p.rotation % 2 === 1;
    const w = (turned ? p.heightPx : p.widthPx) * p.mmPerPx;
    const h = (turned ? p.widthPx : p.heightPx) * p.mmPerPx;
    return { index: i, player: p, w, h, chosen: p.tile === i, mine: p.id === st.you };
  }),
);
const tileScale = computed(() => {
  const totalW = tiles.value.reduce((sum, t) => sum + t.w, 0) || 1;
  const maxH = Math.max(1, ...tiles.value.map((t) => t.h));
  return Math.min(300 / totalW, 110 / maxH);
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

const formatLabel = computed(() => ((me.value?.rotation ?? 0) % 2 === 0 ? 'hochkant' : 'quer'));
</script>

<template>
  <div class="lobby">
    <!-- Control display at the screen edges (KONZEPT.md, section 6.2, step 4 and 5). -->
    <button class="edge up" :class="upEdge" title="Tippen dreht den Pfeil" @click="session.rotate()">
      <span class="arrow">↑</span>
      <span class="label">diese Seite zeigt nach oben</span>
    </button>
    <div v-if="east" class="edge neighbor" :class="eastEdge" :style="{ color: playerColor(east.color) }">
      <span class="arrow">↑</span>
      <span class="label">{{ east.position! + 1 }} {{ east.name }}</span>
    </div>
    <div v-if="west" class="edge neighbor" :class="westEdge" :style="{ color: playerColor(west.color) }">
      <span class="arrow">↑</span>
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
          <div class="muted">Kachel {{ position + 1 }} · {{ formatLabel }} · {{ me.tile === null ? 'nach Beitritt' : 'gewählt' }}</div>
        </div>
      </div>

      <section>
        <h2>Vorlage „Eine Linie“</h2>
        <p class="muted">Tippe auf die Kachel, an der dein Handy liegt. Der Pfeil am Rand muss zur Oberkante der Vorlage zeigen. Wenn nicht: auf den Pfeil tippen.</p>
        <div class="tiles">
          <button
            v-for="t in tiles"
            :key="t.player.id"
            class="tile"
            :class="{ mine: t.mine, chosen: t.chosen }"
            :style="{ width: `${t.w * tileScale}px`, height: `${t.h * tileScale}px`, borderColor: playerColor(t.player.color), background: t.mine ? playerColor(t.player.color) + '33' : undefined }"
            @click="choose(t.index)"
          >
            <span class="num">{{ t.index + 1 }}</span>
            <span class="who" :style="{ color: playerColor(t.player.color) }">{{ t.player.name }}</span>
          </button>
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
.tiles {
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 10px;
  min-height: 120px;
}
.tile {
  flex: none;
  display: grid;
  place-content: center;
  gap: 2px;
  padding: 0;
  font: inherit;
  color: var(--text);
  background: #0c1220;
  border: 2px dashed;
  border-radius: 6px;
  overflow: hidden;
}
.tile.chosen {
  border-style: solid;
}
.tile.mine {
  box-shadow: 0 0 14px rgba(255, 255, 255, 0.25);
}
.num {
  font-size: 20px;
  font-weight: 800;
}
.who {
  font-size: 10px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0 2px;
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
