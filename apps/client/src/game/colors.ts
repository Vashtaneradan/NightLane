/**
 * Colors of the night city (KONZEPT.md, section 8).
 * Player colors are based on the Okabe-Ito palette, made lighter for a dark
 * background, so that they stay different for people with color blindness.
 */
export const PLAYER_COLORS = ['#56b4e9', '#f0a020', '#2ed3a0', '#f0e442', '#ff6b3d', '#e58fc0'] as const;

export function playerColor(i: number): string {
  return PLAYER_COLORS[i % PLAYER_COLORS.length] as string;
}

/** Player color with transparency, for a glow or a light background. */
export function playerColorAlpha(i: number, alpha: number): string {
  const n = Number.parseInt(playerColor(i).slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Player color mixed into a background color ('#rrggbb'), without transparency. */
export function playerColorOn(i: number, amount: number, background: string): string {
  const n = Number.parseInt(playerColor(i).slice(1), 16);
  const b = Number.parseInt(background.slice(1), 16);
  const mix = [16, 8, 0].map((shift) => Math.round(((n >> shift) & 255) * amount + ((b >> shift) & 255) * (1 - amount)));
  return `rgb(${mix.join(', ')})`;
}

/** Names of the player colors, for the race view ("Du bist Blau"). */
export const PLAYER_COLOR_NAMES = ['Blau', 'Orange', 'Grün', 'Gelb', 'Rot', 'Rosa'] as const;

export function playerColorName(i: number): string {
  return PLAYER_COLOR_NAMES[i % PLAYER_COLOR_NAMES.length] as string;
}

export const CITY = {
  background: 0x05080f,
  blocks: [0x0c1220, 0x0f1628, 0x111a2e],
  park: 0x0b1d18,
  tree: 0x123326,
  window: 0xffcf7a,
  road: 0x1b2333,
  sidewalk: 0x0a0f1b,
  edge: 0x8fa3c7,
  lamp: 0xffd9a0,
  headlight: 0xfff3d6,
  tailLight: 0xff3030,
  spark: 0xffe2a8,
  smoke: 0x9aa3b5,
} as const;

/**
 * Colors for the edges between two devices in the lobby. Both devices at one
 * edge show the same color and letter. Not the player colors, so an edge is
 * not mistaken for a player.
 */
export const SEAM_COLORS = ['#ffffff', '#c084fc', '#a3e635', '#22d3ee', '#fb7185'] as const;

export function seamColor(i: number): string {
  return SEAM_COLORS[((i % SEAM_COLORS.length) + SEAM_COLORS.length) % SEAM_COLORS.length] as string;
}

export function seamName(i: number): string {
  return String.fromCharCode(65 + Math.max(0, i));
}
