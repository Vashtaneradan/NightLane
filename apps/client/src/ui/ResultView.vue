<script setup lang="ts">
import { computed } from 'vue';
import { RACE_LAPS } from '@nightlane/shared';
import { playerColor, playerColorAlpha } from '../game/colors.ts';
import { buildResult } from '../game/result.ts';
import type { Session } from '../net/session.ts';

/**
 * Result after the race (KONZEPT.md, section 5, step 7): the winner large with
 * the time, below it all others with the time behind the winner. Best lap and
 * crashes are small under each name. Times never wrap.
 */
const props = defineProps<{ session: Session }>();
const st = props.session.state;
const board = computed(() => buildResult(st.result?.rows ?? [], st.you));
const isHost = computed(() => st.lobby?.players.find((p) => p.id === st.you)?.host === true);
</script>

<template>
  <main class="result">
    <section v-if="board.winner" class="winner">
      <div class="label">Sieger · {{ RACE_LAPS }} Runden</div>
      <h1
        class="name"
        :style="{ color: playerColor(board.winner.color), textShadow: `0 0 22px ${playerColorAlpha(board.winner.color, 0.45)}` }"
      >
        {{ board.winner.name }}
      </h1>
      <div class="time">{{ board.winner.time }}</div>
      <div class="meta">
        <span :class="{ fastest: board.winner.fastest }">beste Runde {{ board.winner.bestLap }}</span> · {{ board.winner.crashes }}
      </div>
    </section>
    <section v-else class="winner">
      <div class="label">{{ RACE_LAPS }} Runden</div>
      <h1 class="title">Ergebnis</h1>
    </section>

    <ol class="list">
      <li
        v-for="r in board.others"
        :key="r.player"
        :class="{ out: !r.finished }"
        :style="r.me ? { background: playerColorAlpha(r.color, 0.14) } : undefined"
      >
        <span class="place">{{ r.finished ? r.place : '–' }}</span>
        <span class="who">
          <span class="who-name" :style="{ color: playerColor(r.color) }">{{ r.name }}</span>
          <span class="meta">
            <span :class="{ fastest: r.fastest }">beste Runde {{ r.bestLap }}</span> · {{ r.crashes }}
          </span>
        </span>
        <span class="gap">{{ r.finished ? r.gap || r.time : 'nicht im Ziel' }}</span>
      </li>
    </ol>

    <div class="actions">
      <button v-if="isHost" class="primary" @click="session.send({ t: 'lobby' })">Zurück zur Lobby</button>
      <p v-else class="wait">Der Host geht zurück zur Lobby.</p>
    </div>
  </main>
</template>

<style scoped>
.result {
  height: 100%;
  overflow: auto;
  box-sizing: border-box;
  max-width: 460px;
  margin: 0 auto;
  /* Room for the sound and full screen buttons in the top right corner. */
  padding: max(60px, calc(env(safe-area-inset-top) + 52px)) max(20px, env(safe-area-inset-right))
    max(24px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left));
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: 1fr auto auto 1fr auto;
  grid-template-areas: '.' 'winner' 'list' '.' 'actions';
  white-space: nowrap;
}

.winner {
  grid-area: winner;
  padding: 0 10px;
  min-width: 0;
}

.label {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--muted);
}

.winner .name,
.winner .title {
  margin: 4px 0 0;
  font-size: clamp(30px, 11vw, 42px);
  font-weight: 800;
  line-height: 1.15;
  overflow: hidden;
  text-overflow: ellipsis;
}

.winner .time {
  margin-top: 4px;
  font-size: 34px;
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.01em;
}

.winner .meta {
  margin-top: 8px;
  font-size: 13px;
}

.meta {
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
}

.fastest {
  color: var(--good);
}

.list {
  grid-area: list;
  list-style: none;
  margin: 26px 0 0;
  padding: 10px 0 0;
  border-top: 1px solid var(--line);
  min-width: 0;
}

.list li {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto;
  column-gap: 10px;
  align-items: center;
  padding: 8px 10px;
  border-radius: 10px;
}

.place {
  font-size: 15px;
  font-weight: 700;
}

.who {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.who-name {
  font-size: 16px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
}

.who .meta {
  font-size: 12px;
}

.gap {
  text-align: right;
  font-size: 16px;
  font-weight: 600;
}

.out .place,
.out .gap {
  color: var(--muted);
}

.out .gap {
  font-size: 13px;
  font-weight: 400;
}

.actions {
  grid-area: actions;
  display: flex;
  flex-direction: column;
  padding-top: 20px;
}

button {
  font: inherit;
  font-size: 17px;
  min-height: 48px;
  color: var(--text);
  background: #1b4a6b;
  border: 1px solid #56b4e9;
  border-radius: 10px;
  padding: 10px 16px;
}

.wait {
  margin: 0;
  text-align: center;
  color: var(--muted);
  white-space: normal;
}

/* Very narrow phones (320 px): less space at the sides, so that the small line fits. */
@media (max-width: 359px) {
  .result {
    padding-left: max(12px, env(safe-area-inset-left));
    padding-right: max(12px, env(safe-area-inset-right));
  }

  .list li {
    padding: 8px 8px;
  }
}

/* Lying across: winner and button on the left, the list on the right. */
@media (orientation: landscape) {
  .result {
    max-width: 860px;
    padding-top: max(24px, env(safe-area-inset-top));
    padding-left: max(32px, env(safe-area-inset-left));
    padding-right: max(32px, env(safe-area-inset-right));
    grid-template-columns: minmax(0, min(290px, 40%)) minmax(0, 1fr);
    grid-template-rows: auto auto;
    grid-template-areas: 'winner list' 'actions list';
    align-content: center;
    column-gap: 32px;
  }

  .actions {
    align-self: end;
  }

  .winner {
    align-self: start;
    padding: 18px 0 0;
  }

  .list {
    align-self: center;
    margin: 0;
    /* Below the buttons in the top right corner. */
    padding: 30px 0 0;
    border-top: 0;
  }

  .list li {
    padding: 6px 10px;
  }
}
</style>
