/**
 * The gliders (KONZEPT.md, section 8.8). Top view, nose to +x, center at 0/0.
 * Unit: 0.1 mm, so a glider is about 100 × 50 units (10 × 5 mm). All gliders
 * have the same footprint. Their physics is in GLIDER_STATS (packages/shared,
 * KONZEPT.md, section 8.9), with the same order.
 *
 * Paths are SVG path data with the commands M, L, H, V, C, Q and Z only.
 * The order is the default order: without a choice, a player gets the glider
 * with the number of the player's color.
 */
export interface Vehicle {
  id: string;
  name: string;
  /** Main surfaces, in the player color. */
  body: string;
  /** Surfaces under the body, in a darker player color (fins, struts). */
  wing: string;
  /** How much darker the wing is than the body, 0 to 1. Default WING_SHADE. Slim gliders have lighter fins. */
  wingShade?: number;
  /** Surfaces on top of the body, in a darker player color (facets, bands). */
  panel: string;
  /** Dark canopy. */
  cockpit: string;
  /** Thin light lines on top. */
  line: string;
  /** Engines: they glow, and the light trail comes out of them. */
  engines: string;
  /** Headlights and position lights. */
  lights: readonly { x: number; y: number }[];
}

/** Size of one path unit in mm. */
export const VEHICLE_UNIT = 0.1;

/** How much darker fins and panels are than the player color, 0 to 1. */
export const WING_SHADE = 0.38;

/**
 * Width of the lane lines in mm at zoom 1: the own lane and the other lanes. The
 * lines and the gliders have the same color, so each hull must be clearly wider
 * than its line (KONZEPT.md, section 8.8).
 */
export const LANE_LINE_MM = { own: 0.9, other: 0.45 } as const;

export const VEHICLES: readonly Vehicle[] = [
  {
    id: 'stiletto',
    name: 'Stiletto',
    body: 'M54 0C36 -3 8 -7 -16 -8L-43 -8Q-49 -8 -49 -4.8L-49 4.8Q-49 8 -43 8L-16 8C8 7 36 3 54 0Z',
    wing: 'M-6 -7L-36 -24.5Q-38 -26 -41 -26L-47.5 -26Q-48.6 -26 -48 -24.5L-41 -7ZM-6 7L-36 24.5Q-38 26 -41 26L-47.5 26Q-48.6 26 -48 24.5L-41 7Z',
    wingShade: 0.2,
    panel: '',
    cockpit: 'M20 0C8 -5 -8 -4.6 -15 -2.6Q-17 0 -15 2.6C-8 4.6 8 5 20 0Z',
    line: 'M50 0L18 0M-20 0L-30 0',
    engines: 'M-47.9 -5H-46.1Q-44.5 -5 -44.5 -3.4V3.4Q-44.5 5 -46.1 5H-47.9Q-49.5 5 -49.5 3.4V-3.4Q-49.5 -5 -47.9 -5ZM-38.9 -1.5H-21.5Q-20 -1.5 -20 0V0Q-20 1.5 -21.5 1.5H-38.9Q-40.4 1.5 -40.4 0V0Q-40.4 -1.5 -38.9 -1.5Z',
    lights: [{ x: 51, y: 0 }],
  },
  {
    id: 'pollux',
    name: 'Pollux',
    body: 'M52 -19C44 -24.5 28 -24.5 10 -24.5L-44 -24.5Q-49 -24.5 -49 -20.5L-49 -17.5Q-49 -13.5 -44 -13.5L10 -13.5C28 -13.5 44 -13.5 52 -19ZM52 19C44 24.5 28 24.5 10 24.5L-44 24.5Q-49 24.5 -49 20.5L-49 17.5Q-49 13.5 -44 13.5L10 13.5C28 13.5 44 13.5 52 19ZM26 0C18 -6.4 2 -7 -22 -6L-26 -4Q-28 0 -26 4L-22 6C2 7 18 6.4 26 0Z',
    wing: 'M9 -15H11.5Q12.5 -15 12.5 -14V14Q12.5 15 11.5 15H9Q8 15 8 14V-14Q8 -15 9 -15ZM-19 -15H-16.5Q-15.5 -15 -15.5 -14V14Q-15.5 15 -16.5 15H-19Q-20 15 -20 14V-14Q-20 -15 -19 -15Z',
    panel: '',
    cockpit: 'M20 0C8.8 -4.3 -5.6 -3.8 -12 -2.2Q-13.8 0 -12 2.2C-5.6 3.8 8.8 4.3 20 0Z',
    line: 'M48 -19L14 -19M48 19L14 19',
    engines: 'M-47.6 -22.5H-46.3Q-44.7 -22.5 -44.7 -20.9V-17.1Q-44.7 -15.5 -46.3 -15.5H-47.6Q-49.2 -15.5 -49.2 -17.1V-20.9Q-49.2 -22.5 -47.6 -22.5ZM-47.6 15.5H-46.3Q-44.7 15.5 -44.7 17.1V20.9Q-44.7 22.5 -46.3 22.5H-47.6Q-49.2 22.5 -49.2 20.9V17.1Q-49.2 15.5 -47.6 15.5Z',
    lights: [{ x: 49, y: -19 }, { x: 49, y: 19 }],
  },
  {
    id: 'nightjar',
    name: 'Nightjar',
    body: 'M46 0C42 -16 18 -26 -50 -26.5C-30 -20 -12 -11 -3 0C-12 11 -30 20 -50 26.5C18 26 42 16 46 0Z',
    wing: '',
    panel: 'M-50 -26.5C-30 -20 -12 -11 -3 0C-12 11 -30 20 -50 26.5C-28 22.5 -6 12 5 0C-6 -12 -28 -22.5 -50 -26.5Z',
    cockpit: 'M38 0C29.6 -5.5 18.8 -4.8 14 -2.8Q11.7 0 14 2.8C18.8 4.8 29.6 5.5 38 0Z',
    line: 'M44 -2C38 -17 8 -24 -30 -25.4M44 2C38 17 8 24 -30 25.4',
    engines: 'M-47.6 -27H-46.3Q-44.7 -27 -44.7 -25.4V-25.4Q-44.7 -23.8 -46.3 -23.8H-47.6Q-49.2 -23.8 -49.2 -25.4V-25.4Q-49.2 -27 -47.6 -27ZM-47.6 23.8H-46.3Q-44.7 23.8 -44.7 25.4V25.4Q-44.7 27 -46.3 27H-47.6Q-49.2 27 -49.2 25.4V25.4Q-49.2 23.8 -47.6 23.8Z',
    lights: [{ x: 43, y: -5 }, { x: 43, y: 5 }],
  },
  {
    id: 'redeye',
    name: 'Redeye',
    body: 'M47 0C47 -12.5 37 -22.5 24 -22.5C11 -22.5 2 -17 -12 -10.5L-45 -3.6Q-50 -3 -50 0Q-50 3 -45 3.6L-12 10.5C2 17 11 22.5 24 22.5C37 22.5 47 12.5 47 0Z',
    wing: 'M-24 -7.5L-40 -15.5Q-42 -16.4 -44.5 -16L-47 -15.4Q-48 -15 -47 -14L-38 -4.6ZM-24 7.5L-40 15.5Q-42 16.4 -44.5 16L-47 15.4Q-48 15 -47 14L-38 4.6Z',
    panel: '',
    cockpit: 'M40 0C30.9 -9.6 19.2 -8.4 14 -4.8Q10 0 14 4.8C19.2 8.4 30.9 9.6 40 0Z',
    line: '',
    engines: 'M-48.6 -2.8H-47.3Q-45.7 -2.8 -45.7 -1.2V1.2Q-45.7 2.8 -47.3 2.8H-48.6Q-50.2 2.8 -50.2 1.2V-1.2Q-50.2 -2.8 -48.6 -2.8Z',
    lights: [{ x: 44, y: -8.5 }, { x: 44, y: 8.5 }],
  },
  {
    id: 'neptune',
    name: 'Neptune',
    body: 'M52 0L32 -4.6L6 -5.2Q2 -5.2 2 -9L2 -11Q2 -15.4 6 -15.4L30 -16.5L42 -21L28 -26L0 -26L-44 -15.5Q-50 -14 -50 -9L-50 9Q-50 14 -44 15.5L0 26L28 26L42 21L30 16.5L6 15.4Q2 15.4 2 11L2 9Q2 5.2 6 5.2L32 4.6Z',
    wing: '',
    panel: 'M-30 -18.8L-44 -15.5Q-50 -14 -50 -9L-50 9Q-50 14 -44 15.5L-30 18.8Z',
    cockpit: 'M6 0C-5.2 -6.2 -19.6 -5.5 -26 -3.1Q-28.6 0 -26 3.1C-19.6 5.5 -5.2 6.2 6 0Z',
    line: 'M48 0L34 0',
    engines: 'M-48.6 -11.2H-47.3Q-45.7 -11.2 -45.7 -9.6V-6.4Q-45.7 -4.8 -47.3 -4.8H-48.6Q-50.2 -4.8 -50.2 -6.4V-9.6Q-50.2 -11.2 -48.6 -11.2ZM-48.6 4.8H-47.3Q-45.7 4.8 -45.7 6.4V9.6Q-45.7 11.2 -47.3 11.2H-48.6Q-50.2 11.2 -50.2 9.6V6.4Q-50.2 4.8 -48.6 4.8Z',
    lights: [{ x: 49, y: 0 }, { x: 39, y: -20.4 }, { x: 39, y: 20.4 }],
  },
  {
    id: 'shuriken',
    name: 'Shuriken',
    body: 'M52 0Q8 -4.5 -6 -26Q-12 -6 -50 0Q-12 6 -6 26Q8 4.5 52 0Z',
    wing: '',
    panel: 'M52 0Q8 4.5 -6 26L-6 0ZM-50 0Q-12 -6 -6 -26L-6 0Z',
    cockpit: 'M14 0C2.8 -4.6 -11.6 -4 -18 -2.3Q-19.9 0 -18 2.3C-11.6 4 2.8 4.6 14 0Z',
    line: '',
    engines: 'M-47.6 -1.8H-46.3Q-44.7 -1.8 -44.7 -0.2V0.2Q-44.7 1.8 -46.3 1.8H-47.6Q-49.2 1.8 -49.2 0.2V-0.2Q-49.2 -1.8 -47.6 -1.8Z',
    lights: [{ x: 49, y: 0 }, { x: -6, y: -24.5 }, { x: -6, y: 24.5 }],
  },
  {
    id: 'mosquito',
    name: 'Mosquito',
    body: 'M56 0C38 -2.6 12 -6.4 -12 -7L-45 -6.4Q-51 -6.4 -51 -3.4L-51 3.4Q-51 6.4 -45 6.4L-12 7C12 6.4 38 2.6 56 0Z',
    wing: 'M-14 -6L-29 -22.5Q-30.5 -24 -33 -24L-50 -24Q-52 -24 -51 -22.5L-43 -6ZM-14 6L-29 22.5Q-30.5 24 -33 24L-50 24Q-52 24 -51 22.5L-43 6ZM27 -3.4L15 -14Q13.8 -15 12 -15L9 -15Q8 -15 8.4 -14L13 -5ZM27 3.4L15 14Q13.8 15 12 15L9 15Q8 15 8.4 14L13 5Z',
    wingShade: 0.2,
    panel: '',
    cockpit: 'M14 0C3 -4.6 -11 -4.2 -18 -2.4Q-19.8 0 -18 2.4C-11 4.2 3 4.6 14 0Z',
    line: 'M52 0L28 0M-24 0L-40 0',
    engines: 'M-49.6 -4H-48.3Q-46.7 -4 -46.7 -2.4V2.4Q-46.7 4 -48.3 4H-49.6Q-51.2 4 -51.2 2.4V-2.4Q-51.2 -4 -49.6 -4ZM-43 -1.3H-28.8Q-27.5 -1.3 -27.5 0V0Q-27.5 1.3 -28.8 1.3H-43Q-44.3 1.3 -44.3 0V0Q-44.3 -1.3 -43 -1.3Z',
    lights: [{ x: 53, y: 0 }],
  },
  {
    id: 'hammerhead',
    name: 'Hammerhead',
    body: 'M48 0C48 -10 45 -19 39 -25.5L31 -25.5C29 -19 27 -13 21 -7.5L-38 -7L-46 -5.5Q-50 -4.5 -50 0Q-50 4.5 -46 5.5L-38 7L21 7.5C27 13 29 19 31 25.5L39 25.5C45 19 48 10 48 0Z',
    wing: '',
    panel: 'M31 -25.5C29 -19 27 -13 21 -7.5L21 7.5C27 13 29 19 31 25.5L34 25.5C32 19 30 13 26 7.5L26 -7.5C30 -13 32 -19 34 -25.5Z',
    cockpit: 'M16 0C4.1 -5 -11.2 -4.4 -18 -2.5Q-20.1 0 -18 2.5C-11.2 4.4 4.1 5 16 0Z',
    line: 'M44 -20Q47 0 44 20',
    engines: 'M-48.9 -4.5H-47.1Q-45.5 -4.5 -45.5 -2.9V2.9Q-45.5 4.5 -47.1 4.5H-48.9Q-50.5 4.5 -50.5 2.9V-2.9Q-50.5 -4.5 -48.9 -4.5Z',
    lights: [{ x: 40, y: -21.5 }, { x: 40, y: 21.5 }],
  },
  {
    id: 'antares',
    name: 'Antares',
    body: 'M20 0C20 7.5 4.8 13.5 -14 13.5C-32.8 13.5 -48 7.5 -48 0C-48 -7.5 -32.8 -13.5 -14 -13.5C4.8 -13.5 20 -7.5 20 0ZM2 -11C10 -20 26 -21.5 40 -19C46 -17.8 49.5 -14.5 49 -10.5C48.6 -8.6 46.8 -8.4 45.5 -9.6C42 -12.6 36 -13.4 28 -12.6L12 -10ZM2 11C10 20 26 21.5 40 19C46 17.8 49.5 14.5 49 10.5C48.6 8.6 46.8 8.4 45.5 9.6C42 12.6 36 13.4 28 12.6L12 10Z',
    wing: '',
    panel: '',
    cockpit: 'M14 0C4.2 -7.2 -8.4 -6.3 -14 -3.6Q-17 0 -14 3.6C-8.4 6.3 4.2 7.2 14 0Z',
    line: 'M-30 0L-44 0',
    engines: 'M-47.6 -4.5H-46.3Q-44.7 -4.5 -44.7 -2.9V2.9Q-44.7 4.5 -46.3 4.5H-47.6Q-49.2 4.5 -49.2 2.9V-2.9Q-49.2 -4.5 -47.6 -4.5Z',
    lights: [{ x: 47.5, y: -11.5 }, { x: 47.5, y: 11.5 }],
  },
  {
    id: 'shortcut',
    name: 'Shortcut',
    body: 'M52 13C42 8 12 7.5 -40 8Q-49 8 -49 13Q-49 19 -40 19L12 19C32 19 42 18 52 13ZM30 9C14 -7 -12 -18 -50 -21C-38 -14 -26 -3 -20 9Z',
    wing: '',
    panel: 'M-50 -21C-38 -14 -26 -3 -20 9L-12 9C-20 -3 -34 -15 -50 -21Z',
    cockpit: 'M32 13.2C22.2 9.1 9.6 9.6 4 11.2Q2.3 13.2 4 15.2C9.6 16.8 22.2 17.3 32 13.2Z',
    line: 'M26 5C10 -9 -14 -17 -40 -19.6',
    engines: 'M-47.6 10H-46.3Q-44.7 10 -44.7 11.6V15.4Q-44.7 17 -46.3 17H-47.6Q-49.2 17 -49.2 15.4V11.6Q-49.2 10 -47.6 10ZM-48.6 -22H-47.4Q-46 -22 -46 -20.6V-20.6Q-46 -19.2 -47.4 -19.2H-48.6Q-50 -19.2 -50 -20.6V-20.6Q-50 -22 -48.6 -22Z',
    lights: [{ x: 49, y: 13 }],
  },
  {
    id: 'dragonfly',
    name: 'Dragonfly',
    body: 'M50 0C42 -4 30 -6.8 14 -7.2L-38 -6.5Q-46 -6.5 -46 0Q-46 6.5 -38 6.5L14 7.2C30 6.8 42 4 50 0ZM44 -19C34.9 -25.2 23.2 -24.5 18 -22.1Q15.4 -19 18 -15.9C23.2 -13.5 34.9 -12.8 44 -19ZM44 19C34.9 12.8 23.2 13.5 18 15.9Q15.4 19 18 22.1C23.2 24.5 34.9 25.2 44 19ZM-20 -19C-29.4 -25.7 -41.6 -24.9 -47 -22.4Q-49.8 -19 -47 -15.6C-41.6 -13.1 -29.4 -12.3 -20 -19ZM-20 19C-29.4 12.3 -41.6 13.1 -47 15.6Q-49.8 19 -47 22.4C-41.6 24.9 -29.4 25.7 -20 19Z',
    wing: 'M8 -6L17 -6L32 -15.5L22 -15.5ZM-12 -6L-3 -6L-24 -15.5L-34 -15.5ZM8 6L17 6L32 15.5L22 15.5ZM-12 6L-3 6L-24 15.5L-34 15.5Z',
    panel: '',
    cockpit: 'M30 0C19.5 -5.3 6 -4.6 0 -2.6Q-2.2 0 0 2.6C6 4.6 19.5 5.3 30 0Z',
    line: 'M46 0L34 0',
    engines: 'M-45.4 -21.8H-44.6Q-43 -21.8 -43 -20.2V-17.8Q-43 -16.2 -44.6 -16.2H-45.4Q-47 -16.2 -47 -17.8V-20.2Q-47 -21.8 -45.4 -21.8ZM-45.4 16.2H-44.6Q-43 16.2 -43 17.8V20.2Q-43 21.8 -44.6 21.8H-45.4Q-47 21.8 -47 20.2V17.8Q-47 16.2 -45.4 16.2Z',
    lights: [{ x: 42, y: -19 }, { x: 42, y: 19 }],
  },
];

/** Role of each glider by its properties (KONZEPT.md, section 8.9), in the order of VEHICLES. */
export const VEHICLE_ROLES: readonly string[] = [
  'Sprinter',
  'Boxer',
  'Kurvenjäger',
  'Langstreckler',
  'Urgewalt',
  'Allrounder',
  'Blitzstarter',
  'Brecher',
  'Haftwunder',
  'Schlitzohr',
  'Luftakrobat',
];

/** A group of gliders in the lobby choice (KONZEPT.md, section 8.8). */
export interface GliderGroup {
  /** The property that is strongest for the gliders of this group. */
  label: string;
  /** Color of the group: a dot before the label and a line on top of each glider. */
  color: string;
  /** Ids of the gliders, the strongest first. */
  ids: readonly string[];
}

/**
 * Groups of the lobby choice. Each glider is in the group of its strongest
 * property (KONZEPT.md, section 8.9). The values can change, thus the groups
 * are a fixed list and do not move when somebody tunes a value.
 */
export const GLIDER_GROUPS: readonly GliderGroup[] = [
  { label: 'Beschleunigung', color: '#ffd84d', ids: ['mosquito', 'dragonfly', 'shortcut'] },
  { label: 'Tempo', color: '#ff7b72', ids: ['stiletto', 'hammerhead', 'redeye'] },
  { label: 'Grip', color: '#4fe0e6', ids: ['antares', 'nightjar'] },
  { label: 'Schild', color: '#b69cff', ids: ['neptune', 'pollux'] },
  { label: 'Ausgewogen', color: '#dfe7f7', ids: ['shuriken'] },
];

/** Glider number i, counted from 0. Numbers wrap around. */
export function vehicle(i: number): Vehicle {
  const n = VEHICLES.length;
  return VEHICLES[((Math.trunc(i) % n) + n) % n] as Vehicle;
}
