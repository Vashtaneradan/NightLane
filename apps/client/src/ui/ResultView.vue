<script setup lang="ts">
import { computed } from 'vue';
import { TICK_RATE } from '@nightlane/shared';
import { playerColor } from '../game/colors.ts';
import { formatTime } from '../game/game.ts';
import type { Session } from '../net/session.ts';

const props = defineProps<{ session: Session }>();
const st = props.session.state;
const rows = computed(() => st.result?.rows ?? []);
const isHost = computed(() => st.lobby?.players.find((p) => p.id === st.you)?.host === true);
</script>

<template>
  <main class="result">
    <h1>Ergebnis</h1>
    <table>
      <thead>
        <tr>
          <th>Platz</th>
          <th>Name</th>
          <th>Zeit</th>
          <th>Beste Runde</th>
          <th>Abflüge</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.player" :class="{ me: r.player === st.you }">
          <td>{{ r.place > 0 ? r.place : '–' }}</td>
          <td :style="{ color: playerColor(r.color) }">{{ r.name }}</td>
          <td>{{ r.totalTicks > 0 ? formatTime(r.totalTicks / TICK_RATE) : 'nicht im Ziel' }}</td>
          <td>{{ r.bestLapTicks > 0 ? formatTime(r.bestLapTicks / TICK_RATE) : '–' }}</td>
          <td>{{ r.crashes }}</td>
        </tr>
      </tbody>
    </table>
    <button v-if="isHost" class="primary" @click="session.send({ t: 'lobby' })">Zurück zur Lobby</button>
    <p v-else class="muted">Der Host geht zurück zur Lobby.</p>
  </main>
</template>

<style scoped>
.result {
  height: 100%;
  overflow: auto;
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 18px;
  padding: 24px;
}
h1 {
  margin: 0;
}
table {
  border-collapse: collapse;
  font-size: 15px;
}
th,
td {
  padding: 6px 10px;
  text-align: left;
  border-bottom: 1px solid var(--line);
}
th {
  color: var(--muted);
  font-weight: 400;
  font-size: 12px;
}
tr.me td {
  font-weight: 700;
}
button {
  font: inherit;
  font-size: 18px;
  color: var(--text);
  background: #1b4a6b;
  border: 1px solid #56b4e9;
  border-radius: 10px;
  padding: 10px 16px;
}
.muted {
  color: var(--muted);
}
</style>
