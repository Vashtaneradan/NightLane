<script setup lang="ts">
import { ELEMENT_NAMES, type TrackElements } from '@nightlane/shared';
import CloseButton from './CloseButton.vue';
import ElementPicture from './ElementPicture.vue';

/**
 * "Strecke einstellen" of the host (KONZEPT.md, sections 7.5 and 8.5): one
 * card for each track element, with a picture of how it looks in the race.
 */
defineProps<{ elements: TrackElements }>();
const emit = defineEmits<{ toggle: [key: keyof TrackElements]; close: [] }>();

const CARDS: readonly { key: keyof TrackElements; text: string }[] = [
  { key: 'banked', text: 'Schräg, also mehr Tempo' },
  { key: 'cross', text: 'Hier kann es krachen' },
  { key: 'bridge', text: 'Hier kracht es nicht' },
];
</script>

<template>
  <section class="settings" aria-label="Strecke einstellen">
    <div class="head">
      <div>
        <h2>Strecke einstellen</h2>
        <p>Was darf vorkommen?</p>
      </div>
      <CloseButton @click="emit('close')" />
    </div>
    <div class="cards">
      <button v-for="c in CARDS" :key="c.key" class="element" :class="{ on: elements[c.key] }" role="switch" :aria-checked="elements[c.key]" @click="emit('toggle', c.key)">
        <span class="art"><ElementPicture :kind="c.key" :on="elements[c.key]" /></span>
        <span class="mark"><svg v-if="elements[c.key]" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.5l4 4 8-9" /></svg></span>
        <span class="text"><strong>{{ ELEMENT_NAMES[c.key] }}</strong><span>{{ c.text }}</span></span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.settings {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.head {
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
p {
  margin: 1px 0 0;
  font-size: 13px;
  color: var(--muted);
}
.cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.element {
  position: relative;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
  border: 1.5px solid var(--line);
  border-radius: 14px;
  background: #0d1424;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.element.on {
  border-color: var(--accent);
}
.art {
  display: block;
  aspect-ratio: 6 / 5;
}
.element:not(.on) .art {
  opacity: 0.4;
  filter: grayscale(1);
}
.mark {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 22px;
  height: 22px;
  border: 2px solid rgba(232, 238, 252, 0.6);
  border-radius: 50%;
  background: rgba(5, 8, 15, 0.7);
}
.on .mark {
  border-color: var(--accent);
  background: var(--accent);
}
.mark svg {
  display: block;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: #04211f;
  stroke-width: 3;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 8px 9px;
  font-size: 12px;
  line-height: 1.25;
  color: #aebad4;
}
.text strong {
  font-size: 14px;
  color: var(--text);
}
.element:not(.on) .text strong {
  color: var(--muted);
}
/* Phone across: the settings are at the right side. One row for each element. */
@media (orientation: landscape) and (max-height: 560px) {
  .cards {
    grid-template-columns: minmax(0, 1fr);
  }
  .element {
    flex-direction: row;
    align-items: center;
  }
  .art {
    position: relative;
    flex: none;
    width: 92px;
    aspect-ratio: auto;
    align-self: stretch;
    min-height: min(76px, 20dvh);
  }
  /* The picture does not make its row higher. */
  .art > .picture {
    position: absolute;
    inset: 0;
  }
  .text {
    padding-right: 34px;
  }
}
</style>
