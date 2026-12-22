<script setup lang="ts">
import { MAX_DEVICES, RACE_LAPS } from '@nightlane/shared';
import CloseButton from './CloseButton.vue';
import GliderIcon from './GliderIcon.vue';

/**
 * "Anleitung" in the menu of the lobby (KONZEPT.md, section 8.5): how the game
 * works, in four short steps. The step "Gas geben" has the same words as the
 * short guide in the countdown of the first race (NetHud.vue).
 */
defineProps<{ vehicle: number; color: string }>();
const emit = defineEmits<{ close: [] }>();
</script>

<template>
  <div class="guide-back" @click.self="emit('close')">
    <section class="guide" aria-label="Anleitung" :style="{ '--c': color }">
      <div class="head">
        <h2>So funktioniert NightLane</h2>
        <CloseButton @click="emit('close')" />
      </div>
      <ol>
        <li>
          <span class="art">
            <svg viewBox="0 0 64 64" aria-hidden="true">
              <rect class="phone" x="6" y="9" width="25" height="46" rx="5" />
              <rect class="phone" x="33" y="9" width="25" height="46" rx="5" />
              <rect class="track" x="15" y="20" width="34" height="24" rx="12" />
            </svg>
          </span>
          <div>
            <h3>Allein oder zusammen</h3>
            <p>Über <b>„Einladen“</b> kommen andere mit QR-Code oder Raumcode dazu. Legt bis zu {{ MAX_DEVICES }} Geräte aneinander: Die Strecke läuft über alle. Allein auf einem Gerät geht es auch.</p>
          </div>
        </li>
        <li>
          <span class="art"><GliderIcon :vehicle="vehicle" :color="color" /></span>
          <div>
            <h3>Gleiter wählen</h3>
            <p>Ein <b>Gleiter</b> ist dein Rennfahrzeug. Er hat keine Räder, sondern schwebt über der Strecke. Manche beschleunigen schneller, andere halten besser in der Kurve.</p>
          </div>
        </li>
        <li>
          <span class="art">
            <svg viewBox="0 0 64 64" aria-hidden="true">
              <rect class="phone" x="18" y="7" width="28" height="50" rx="5" />
              <circle class="wave" cx="32" cy="35" r="9" />
              <circle class="finger" cx="32" cy="35" r="6" />
            </svg>
          </span>
          <div>
            <h3>Gas geben</h3>
            <p><b>Drücken</b> = Gas, <b>loslassen</b> = langsamer. Egal wo auf deinem eigenen Gerät, auch wenn dein Gleiter gerade über ein anderes fährt. Er lenkt von selbst.</p>
          </div>
        </li>
        <li>
          <span class="art">
            <svg viewBox="0 0 64 64" aria-hidden="true">
              <path class="track" d="M8 18h22a14 14 0 0 1 0 28H8" />
              <path class="slide" d="M42 22l13-9M49 12.5l6.5 .5-1.5 6.5" />
            </svg>
          </span>
          <div>
            <h3>Kurven und Ziel</h3>
            <p>Vor der Kurve <b>loslassen</b>. Wer zu schnell ist, fliegt raus und verliert Zeit. Wer zuerst {{ RACE_LAPS }} Runden schafft, gewinnt.</p>
          </div>
        </li>
      </ol>
    </section>
  </div>
</template>

<style scoped>
.guide-back {
  position: absolute;
  inset: 0;
  z-index: 25;
  display: flex;
  align-items: flex-end;
  background: rgba(5, 8, 15, 0.45);
}
.guide {
  width: 100%;
  max-width: 520px;
  max-height: calc(100% - max(16px, env(safe-area-inset-top)));
  margin: 0 auto;
  overflow-y: auto;
  padding: 0 16px max(18px, calc(env(safe-area-inset-bottom) + 12px));
  border-top: 1px solid var(--line);
  border-radius: 16px 16px 0 0;
  background: #0a0f1c;
}
/* The X stays when the text scrolls. */
.head {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 12px 0 8px;
  background: inherit;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
h2 {
  margin: 0;
  font-size: 19px;
  line-height: 1.2;
}
ol {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin: 4px 0 0;
  padding: 0;
  list-style: none;
}
li {
  display: flex;
  align-items: flex-start;
  gap: 14px;
}
.art {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 64px;
  border-radius: 14px;
  background: #131c32;
}
.art > svg {
  width: 100%;
  height: 100%;
}
.art > .glider {
  width: 54px;
  height: 27px;
}
h3 {
  margin: 0 0 3px;
  font-size: 16px;
  line-height: 1.25;
}
p {
  margin: 0;
  font-size: 14px;
  line-height: 1.4;
  color: #c3cde3;
}
b {
  color: var(--text);
}
.phone {
  fill: #0a1020;
  stroke: #8fa3c7;
  stroke-width: 2;
}
.track {
  fill: none;
  stroke: var(--c);
  stroke-width: 4;
  stroke-linecap: round;
}
.slide {
  fill: none;
  stroke: #ff7a6e;
  stroke-width: 3;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.finger {
  fill: var(--c);
}
.wave {
  fill: none;
  stroke: var(--c);
  stroke-width: 2;
  transform-origin: 32px 35px;
  animation: wave 1.6s ease-out infinite;
}
@keyframes wave {
  from {
    transform: scale(0.7);
    opacity: 1;
  }
  to {
    transform: scale(1.5);
    opacity: 0;
  }
}
/* Small phones: the text gets more space. */
@media (max-width: 345px) {
  ol {
    gap: 12px;
  }
  li {
    gap: 11px;
  }
  .art {
    width: 48px;
    height: 48px;
  }
  .art > .glider {
    width: 42px;
    height: 21px;
  }
  p {
    font-size: 13px;
    line-height: 1.35;
  }
}
/* Phone across: two steps next to each other. */
@media (orientation: landscape) and (max-height: 560px) {
  .guide {
    max-width: 860px;
  }
  ol {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px 22px;
    margin-top: 0;
  }
  .art {
    width: 48px;
    height: 48px;
  }
  .art > .glider {
    width: 42px;
    height: 21px;
  }
  p {
    font-size: 13px;
    line-height: 1.35;
  }
}
@media (prefers-reduced-motion: reduce) {
  .wave {
    animation: none;
  }
}
</style>
