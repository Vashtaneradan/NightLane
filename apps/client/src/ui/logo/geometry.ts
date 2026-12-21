/**
 * The NightLane logo (KONZEPT.md, section 8.5): two gliders pass each other on
 * two diagonal lanes, each with a light trail, and the title lies across the middle.
 * Unit: logo units, the view box is 940 × 580. y points down, like on the screen.
 */
import { VEHICLES, type Vehicle } from '../../game/vehicles.ts';

export const LOGO_VIEWBOX = '0 40 940 580';
export const LOGO_WIDTH = 940;
/** y of the top edge of the view box. */
export const LOGO_TOP = 40;
export const LOGO_BG = '#05080f';
export const LOGO_TEAL = '#3fe6d8';
export const LOGO_MAGENTA = '#ff4fb4';

/** Angle of the lanes in degrees. Lane a goes up to the right, lane b down to the left. */
export const LOGO_ANGLE = -32;
const CX = 470;
const CY = 290;
/** Distance of each lane from the middle, and how far each glider is past the middle. */
const LANE = 92.5;
export const LOGO_AHEAD = 120;
/** Logo units per path unit of a glider. */
const SCALE = 2.625;
export const TRAIL_LENGTH = 475;
export const TRAIL_WIDTH = 25;
/** A glider with two engines has two trails, each a little narrower. */
export const TWIN_TRAIL_WIDTH = 0.72;
export const FLAME_LENGTH = 74;
/** Distance between two light pulses that run back along a trail. */
export const FLOW_PERIOD = 54;

/** The pairs of gliders, one at a time. Lane a is teal, lane b magenta. */
export const LOGO_PAIRS: readonly (readonly [string, string])[] = [
  ['stiletto', 'shuriken'],
  ['mosquito', 'hammerhead'],
  ['nightjar', 'redeye'],
  ['neptune', 'pollux'],
  ['dragonfly', 'antares'],
];

/**
 * The logo keeps the slim shapes of the Stiletto and the Mosquito, the same as in the
 * app icon. In the race, both have a wider hull (KONZEPT.md, section 8.8).
 */
const LOGO_SHAPES: Readonly<Record<string, Partial<Vehicle>>> = {
  stiletto: {
    body: 'M54 0C34 -1.6 6 -4.2 -18 -5.2L-44 -5.2Q-49 -5.2 -49 -3L-49 3Q-49 5.2 -44 5.2L-18 5.2C6 4.2 34 1.6 54 0Z',
    wing: 'M-12 -4.6L-38 -22Q-40 -23.4 -43 -23.4L-47.5 -23.4Q-48.5 -23.4 -48 -22L-40 -4.6ZM-12 4.6L-38 22Q-40 23.4 -43 23.4L-47.5 23.4Q-48.5 23.4 -48 22L-40 4.6Z',
    cockpit: 'M16 0C4.8 -3.7 -9.6 -3.3 -16 -1.9Q-17.5 0 -16 1.9C-9.6 3.3 4.8 3.7 16 0Z',
    engines: 'M-47.9 -3.2H-46.1Q-44.5 -3.2 -44.5 -1.6V1.6Q-44.5 3.2 -46.1 3.2H-47.9Q-49.5 3.2 -49.5 1.6V-1.6Q-49.5 -3.2 -47.9 -3.2ZM-38.9 -1.1H-21.1Q-20 -1.1 -20 0V0Q-20 1.1 -21.1 1.1H-38.9Q-40 1.1 -40 0V0Q-40 -1.1 -38.9 -1.1Z',
  },
  mosquito: {
    body: 'M56 0C36 -1.4 10 -4.4 -14 -4.8L-46 -4.2Q-51 -4.2 -51 -2L-51 2Q-51 4.2 -46 4.2L-14 4.8C10 4.4 36 1.4 56 0Z',
    wing: 'M-18 -4.2L-30 -18.5Q-31.5 -20 -34 -20L-50 -20Q-52 -20 -51 -18.5L-44 -4.2ZM-18 4.2L-30 18.5Q-31.5 20 -34 20L-50 20Q-52 20 -51 18.5L-44 4.2ZM24 -2.6L14 -10.5Q13 -11.2 11.5 -11.2L9.5 -11.2Q8.6 -11.2 9 -10.2L13 -3.4ZM24 2.6L14 10.5Q13 11.2 11.5 11.2L9.5 11.2Q8.6 11.2 9 10.2L13 3.4Z',
    cockpit: 'M10 0C-0.5 -3.5 -14 -3 -20 -1.7Q-21.4 0 -20 1.7C-14 3 -0.5 3.5 10 0Z',
    engines: 'M-49.6 -2.8H-48.3Q-46.7 -2.8 -46.7 -1.2V1.2Q-46.7 2.8 -48.3 2.8H-49.6Q-51.2 2.8 -51.2 1.2V-1.2Q-51.2 -2.8 -49.6 -2.8ZM-43.1 -0.9H-28.9Q-28 -0.9 -28 0V0Q-28 0.9 -28.9 0.9H-43.1Q-44 0.9 -44 0V0Q-44 -0.9 -43.1 -0.9Z',
  },
};

/** Unit vector along lane a, and the normal of the lanes (to the upper left). */
const rad = (LOGO_ANGLE * Math.PI) / 180;
export const LANE_DIR = { x: Math.cos(rad), y: Math.sin(rad) };
export const LANE_NORMAL = { x: Math.sin(rad), y: -Math.cos(rad) };

export interface Spot {
  x: number;
  y: number;
}

const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4, Z: 0 };

/**
 * The engines of a glider: back end and middle of each engine, in path units.
 * A long thin shape in the engines path is a light line, not an engine.
 */
export function engineSpots(v: Vehicle): Spot[] {
  const tokens = v.engines.match(/[A-Za-z]|-?\d*\.?\d+/g) ?? [];
  const shapes: Spot[][] = [];
  let points: Spot[] = [];
  let x = 0;
  let y = 0;
  let k = 0;
  let cmd = '';
  while (k < tokens.length) {
    const t = tokens[k] as string;
    if (/[A-Za-z]/.test(t)) {
      cmd = t;
      k++;
      if (cmd === 'M' && points.length > 0) {
        shapes.push(points);
        points = [];
      }
      if (cmd === 'Z') continue;
    }
    const n = ARGS[cmd] ?? 0;
    const args = tokens.slice(k, k + n).map(Number);
    k += n;
    if (cmd === 'H') x = args[0] ?? x;
    else if (cmd === 'V') y = args[0] ?? y;
    else {
      x = args[n - 2] ?? x;
      y = args[n - 1] ?? y;
    }
    points.push({ x, y });
  }
  if (points.length > 0) shapes.push(points);
  const spots: Spot[] = [];
  for (const s of shapes) {
    const xs = s.map((p) => p.x);
    const ys = s.map((p) => p.y);
    if (Math.max(...xs) - Math.min(...xs) >= 8) continue;
    spots.push({ x: Math.min(...xs), y: (Math.min(...ys) + Math.max(...ys)) / 2 });
  }
  return spots;
}

/** Outline of a straight trail from x0 (no width) to x1 (width w), along the x axis. */
export function taper(x0: number, x1: number, w: number, power: number): string {
  const top: string[] = [];
  const bottom: string[] = [];
  const n = 18;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const x = (x0 + (x1 - x0) * u).toFixed(1);
    const h = ((w * u ** power) / 2).toFixed(1);
    top.push(`${x} -${h}`);
    bottom.unshift(`${x} ${h}`);
  }
  return `M${[...top, ...bottom].join(' L')}Z`;
}

export interface TrailShapes {
  glow: string;
  main: string;
  core: string;
  flame: string;
}

/** The shapes of one trail, in the frame of its engine (engine at 0/0, trail to -x). */
export function trailShapes(width: number): TrailShapes {
  const w = TRAIL_WIDTH * width;
  return {
    glow: taper(-TRAIL_LENGTH, 0, w * 2.6, 0.8),
    main: taper(-TRAIL_LENGTH, 0, w, 0.9),
    core: taper(-TRAIL_LENGTH * 0.55, 0, w * 0.34, 1.2),
    flame: taper(-FLAME_LENGTH, 0, w * 0.95, 0.7),
  };
}

export interface Ship {
  vehicle: Vehicle;
  /** Middle of the glider, in logo units. */
  pos: Spot;
  /** Direction of flight: 1 for lane a, -1 for lane b. */
  side: 1 | -1;
  color: string;
  /** Fins and panels: the color mixed with the night background, like in the race. */
  dark: string;
  /** Transform of the glider paths. */
  body: string;
  /** Transform of the trail frame: origin at the back of the engines, x in the direction of flight. */
  frame: string;
  /** One trail per engine: offset across the direction of flight, and relative width. */
  trails: { y: number; width: number }[];
}

/** The color mixed with the night background. */
export function nightMix(color: string, amount: number): string {
  const n = Number.parseInt(color.slice(1), 16);
  const bg = Number.parseInt(LOGO_BG.slice(1), 16);
  const c = [16, 8, 0].map((s) => Math.round(((n >> s) & 255) * amount + ((bg >> s) & 255) * (1 - amount)));
  return `rgb(${c.join(' ')})`;
}

/** A glider of the logo on lane a (teal, up to the right) or lane b (magenta, down to the left). */
export function ship(id: string, lane: 'a' | 'b'): Ship {
  const race = VEHICLES.find((v) => v.id === id);
  if (!race) throw new Error(`no glider ${id}`);
  const vehicle: Vehicle = { ...race, ...LOGO_SHAPES[id] };
  const side = lane === 'a' ? 1 : -1;
  const heading = lane === 'a' ? LOGO_ANGLE : LOGO_ANGLE + 180;
  const pos = {
    x: CX + side * (LANE_NORMAL.x * LANE + LANE_DIR.x * LOGO_AHEAD),
    y: CY + side * (LANE_NORMAL.y * LANE + LANE_DIR.y * LOGO_AHEAD),
  };
  const spots = engineSpots(vehicle);
  const back = -Math.min(...spots.map((s) => s.x)) - 0.5;
  const engine = { x: pos.x - side * LANE_DIR.x * back * SCALE, y: pos.y - side * LANE_DIR.y * back * SCALE };
  const color = lane === 'a' ? LOGO_TEAL : LOGO_MAGENTA;
  const f = (n: number): string => n.toFixed(2);
  return {
    vehicle,
    pos,
    side,
    color,
    dark: nightMix(color, 0.62),
    // The paths have y up, like in the race: mirror y.
    body: `translate(${f(pos.x)} ${f(pos.y)}) rotate(${heading}) scale(${SCALE} ${-SCALE})`,
    frame: `translate(${f(engine.x)} ${f(engine.y)}) rotate(${heading})`,
    trails: spots.map((s) => ({ y: -s.y * SCALE, width: spots.length > 1 ? TWIN_TRAIL_WIDTH : 1 })),
  };
}

/** Time (0 to 1) at which the CSS curve cubic-bezier(x1, y1, x2, y2) reaches the progress p. */
export function bezierTime(p: number, curve: readonly [number, number, number, number]): number {
  const [x1, y1, x2, y2] = curve;
  const at = (t: number, a: number, b: number): number => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid, y1, y2) < p) lo = mid;
    else hi = mid;
  }
  return at(lo, x1, x2);
}

/** A fixed random sequence, so the flames flicker the same way each time. */
export function randomSequence(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}
