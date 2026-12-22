import { GLIDER_STATS, STANDARD_GLIDER, type GliderStats } from '@nightlane/shared';

/** The properties of a glider as the lobby shows them (KONZEPT.md, section 8.9). */
export interface GliderCard {
  /** Filled segments for each value: 1 for the lowest value of all gliders, CARD_STEPS for the highest. */
  rows: { label: string; level: number }[];
  /** Shield points. */
  shield: number;
}

/** Number of segments of a row. */
export const CARD_STEPS = 5;

const ROWS: readonly { label: string; value: (g: GliderStats) => number }[] = [
  // The scale of the weight is logarithmic: the same factor of weight is the same number of segments.
  { label: 'Beschleunigung', value: (g) => -Math.log(g.weight) },
  { label: 'Tempo', value: (g) => g.maxSpeed },
  { label: 'Grip', value: (g) => g.grip },
];

export const MAX_SHIELD = Math.max(...GLIDER_STATS.map((g) => g.shield));

function level(value: (g: GliderStats) => number, g: GliderStats): number {
  const all = GLIDER_STATS.map(value);
  const min = Math.min(...all);
  const max = Math.max(...all);
  return max > min ? 1 + Math.round(((CARD_STEPS - 1) * (value(g) - min)) / (max - min)) : CARD_STEPS;
}

/** The card of a glider. An unknown number gets the standard glider. */
export function gliderCard(vehicle: number): GliderCard {
  const g = GLIDER_STATS[vehicle] ?? (GLIDER_STATS[STANDARD_GLIDER] as GliderStats);
  return { rows: ROWS.map((r) => ({ label: r.label, level: level(r.value, g) })), shield: g.shield };
}
