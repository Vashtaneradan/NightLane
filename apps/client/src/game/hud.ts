/**
 * Values and place of the race HUD (KONZEPT.md, section 8.4). No DOM and no
 * PixiJS here, so the tests can check all of it.
 */

/**
 * Scale of the gliders: 1 mm on the table is 450 mm in the shown city. A glider
 * of about 10 mm is then a vehicle of about 4.5 m (KONZEPT.md, section 8.4).
 */
export const WORLD_SCALE = 450;
/** km/h for a speed of 1 mm/s on the table. */
export const KMH_PER_MM_S = (WORLD_SCALE * 3.6) / 1000;
/** End of the tacho scale in km/h. The fastest glider (372 mm/s) gets about 603 km/h. */
export const TACHO_MAX_KMH = 650;

/** Speed on the table (mm/s) as speed in the shown city (km/h). */
export function kmh(mmPerSecond: number): number {
  return mmPerSecond * KMH_PER_MM_S;
}

export interface PlaceCar {
  /** Completed laps. */
  laps: number;
  /** Tick where the current lap started. After the finish: the finish tick. */
  lapStartTick: number;
  /** Total distance on the own lane in mm. */
  distance: number;
}

/**
 * Place of each car, 1 is the first. Cars in the finish come first, in the order
 * of their finish ticks. The other cars follow by their distance. With the same
 * value the car with the lower index is in front.
 */
export function racePlaces(cars: readonly PlaceCar[], totalLaps: number): number[] {
  const order = cars.map((c, i) => ({ i, done: c.laps >= totalLaps, tick: c.lapStartTick, d: c.distance }));
  order.sort((a, b) => {
    if (a.done !== b.done) return a.done ? -1 : 1;
    if (a.done) return a.tick - b.tick || a.i - b.i;
    return b.d - a.d || a.i - b.i;
  });
  const places = cars.map(() => 0);
  order.forEach((c, k) => {
    places[c.i] = k + 1;
  });
  return places;
}

/** Forms of the HUD: wide (tacho with a column at its side), narrow (tacho on top) and small (a box). */
export type HudForm = 'wide' | 'narrow' | 'small';

export interface HudSize {
  form: HudForm;
  width: number;
  height: number;
}

/** Sizes in CSS px. NetHud.vue uses the same sizes. The order is the order of preference. */
export const HUD_SIZES: readonly HudSize[] = [
  { form: 'wide', width: 276, height: 182 },
  { form: 'narrow', width: 146, height: 228 },
  { form: 'small', width: 146, height: 78 },
];

export interface HudPlacement {
  form: HudForm;
  /** Top left corner in CSS px. */
  x: number;
  y: number;
  /** False: no free area was large enough. The small form then covers a part of the road. */
  free: boolean;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PlaceHudInput {
  /** Screen size in CSS px. */
  width: number;
  height: number;
  /** Safe area of the screen (notch, home bar). */
  insets: Insets;
  /** Points on the centerline of the road, in screen CSS px. */
  road: readonly { x: number; y: number }[];
  /** Distance from the centerline that the HUD must keep, in CSS px. */
  radius: number;
  /** Distance from the screen edge, in CSS px. */
  margin?: number;
}

/** Size of one cell of the occupancy grid, in CSS px. */
const CELL = 6;

/**
 * Find a place for the HUD where it does not cover the road (KONZEPT.md, section 8.4).
 *
 * The road goes into a grid of cells. Each form is tested in the order of
 * HUD_SIZES, at all positions in the grid. The first form that fits wins. It
 * goes into the free area nearest to the top left corner: in the middle of that
 * area, or at the screen edge when the area touches the top edge or a side
 * edge. When no form fits, the small form goes where it covers the smallest
 * part of the road.
 */
export function placeHud(input: PlaceHudInput): HudPlacement {
  const { width, height, insets, road, radius } = input;
  const margin = input.margin ?? 10;
  const cols = Math.max(1, Math.ceil(width / CELL));
  const rows = Math.max(1, Math.ceil(height / CELL));

  // A cell is taken when its center is nearer to the road than radius.
  const taken = new Uint8Array(cols * rows);
  const r2 = radius * radius;
  for (const p of road) {
    if (p.x < -radius || p.y < -radius || p.x > width + radius || p.y > height + radius) continue;
    const c0 = Math.max(0, Math.floor((p.x - radius) / CELL));
    const c1 = Math.min(cols - 1, Math.floor((p.x + radius) / CELL));
    const r0 = Math.max(0, Math.floor((p.y - radius) / CELL));
    const r1 = Math.min(rows - 1, Math.floor((p.y + radius) / CELL));
    for (let r = r0; r <= r1; r++) {
      const dy = (r + 0.5) * CELL - p.y;
      for (let c = c0; c <= c1; c++) {
        const dx = (c + 0.5) * CELL - p.x;
        if (dx * dx + dy * dy <= r2) taken[r * cols + c] = 1;
      }
    }
  }

  // Sum table: sum[r][c] = taken cells above and left of (r, c).
  const sum = new Uint32Array((rows + 1) * (cols + 1));
  for (let r = 0; r < rows; r++) {
    let line = 0;
    for (let c = 0; c < cols; c++) {
      line += taken[r * cols + c] as number;
      sum[(r + 1) * (cols + 1) + c + 1] = (sum[r * (cols + 1) + c + 1] as number) + line;
    }
  }
  const covered = (x: number, y: number, w: number, h: number): number => {
    const c0 = Math.max(0, Math.floor(x / CELL));
    const r0 = Math.max(0, Math.floor(y / CELL));
    const c1 = Math.min(cols, Math.ceil((x + w) / CELL));
    const r1 = Math.min(rows, Math.ceil((y + h) / CELL));
    const at = (r: number, c: number): number => sum[r * (cols + 1) + c] as number;
    return at(r1, c1) - at(r0, c1) - at(r1, c0) + at(r0, c0);
  };

  const left = insets.left + margin;
  const top = insets.top + margin;
  const positions = (size: HudSize): { x: number; y: number }[] => {
    const right = width - insets.right - margin - size.width;
    const bottom = height - insets.bottom - margin - size.height;
    if (right < left || bottom < top) return [];
    const out: { x: number; y: number }[] = [];
    for (let y = top; y <= bottom; y += CELL) {
      for (let x = left; x <= right; x += CELL) out.push({ x, y });
      // The last position at the right edge, so the HUD can also sit in the right corner.
      if ((right - left) % CELL !== 0) out.push({ x: right, y });
    }
    if ((bottom - top) % CELL !== 0) {
      for (let x = left; x <= right; x += CELL) out.push({ x, y: bottom });
      out.push({ x: right, y: bottom });
    }
    return out;
  };
  // Top first, then left.
  const score = (p: { x: number; y: number }): number => p.y + 0.5 * p.x;

  for (const size of HUD_SIZES) {
    const free = (x: number, y: number): boolean => covered(x, y, size.width, size.height) === 0;
    let best: { x: number; y: number } | null = null;
    for (const p of positions(size)) {
      if (!free(p.x, p.y)) continue;
      if (!best || score(p) < score(best)) best = p;
    }
    if (!best) continue;
    // In the middle of the free area. At the top edge or at a side edge the HUD stays at that edge.
    const right = width - insets.right - margin - size.width;
    const bottom = height - insets.bottom - margin - size.height;
    const p = best;
    const [y0, y1] = freeRun(top, bottom, p.y, (y) => free(p.x, y));
    const y = y0 <= top ? top : (y0 + y1) / 2;
    const [x0, x1] = freeRun(left, right, p.x, (x) => free(x, y));
    const x = x0 <= left ? left : x1 >= right ? right : (x0 + x1) / 2;
    return { form: size.form, x: Math.round(x), y: Math.round(y), free: true };
  }

  const small = HUD_SIZES[HUD_SIZES.length - 1] as HudSize;
  let best = { x: left, y: top };
  let bestCover = Infinity;
  for (const p of positions(small)) {
    const cover = covered(p.x, p.y, small.width, small.height);
    if (cover < bestCover || (cover === bestCover && score(p) < score(best))) {
      best = p;
      bestCover = cover;
    }
  }
  return { form: small.form, x: Math.round(best.x), y: Math.round(best.y), free: false };
}

/**
 * The free positions around start, from lo to hi, in steps of one cell. A
 * position between two free positions is free too, because its box covers no
 * other cells.
 */
function freeRun(lo: number, hi: number, start: number, free: (v: number) => boolean): [number, number] {
  let a = start;
  while (a > lo) {
    const next = Math.max(lo, a - CELL);
    if (!free(next)) break;
    a = next;
  }
  let b = start;
  while (b < hi) {
    const next = Math.min(hi, b + CELL);
    if (!free(next)) break;
    b = next;
  }
  return [a, b];
}

/** A round place on the screen that the number of the countdown must not cover, in CSS px. */
export interface KeepClear {
  x: number;
  y: number;
  r: number;
}

/** Size of the countdown in CSS px: the number and the text under it, without and with the short guide of the first race. */
export const COUNTDOWN_SIZE = { width: 210, height: 180 };
export const COUNTDOWN_GUIDE_SIZE = { width: 246, height: 256 };

export interface PlaceCountdownInput {
  /** Screen size in CSS px. */
  width: number;
  height: number;
  hud: HudPlacement;
  /** Size of the number with the texts under it, in CSS px. */
  box: { width: number; height: number };
  /** The start line, if it is on this screen. */
  keepClear: KeepClear | null;
}

/**
 * Place for the number of the countdown: the middle of its top edge, in CSS px.
 *
 * The number goes into the larger part of the screen above or below the HUD.
 * On a phone that lies across, there is more space next to the HUD. If the
 * number is over the start line there, it goes to the nearest place where it
 * covers neither the start line nor the HUD (KONZEPT.md, section 8.4).
 */
export function placeCountdown(input: PlaceCountdownInput): { x: number; y: number } {
  const { width, height, hud, box, keepClear } = input;
  const size = HUD_SIZES.find((s) => s.form === hud.form) as HudSize;
  const above = hud.y;
  const below = height - hud.y - size.height;
  const before = hud.x;
  const after = width - hud.x - size.width;
  let home: { x: number; y: number };
  if (Math.max(above, below) < box.height && Math.max(before, after) > 280) {
    home = { x: before > after ? before / 2 : width - after / 2, y: Math.max(0, (height - box.height) / 2) };
  } else {
    const top = above > below ? (above - box.height) / 2 : hud.y + size.height + (below - box.height) / 2;
    home = { x: width / 2, y: Math.max(0, top) };
  }

  const round = (p: { x: number; y: number }): { x: number; y: number } => ({ x: Math.round(p.x), y: Math.round(p.y) });
  if (!keepClear) return round(home);

  const { x: kx, y: ky, r } = keepClear;
  /** Part of the box that is over the start line and over the HUD, in px². */
  const covered = (x: number, y: number): number => {
    const half = box.width / 2;
    const over = (x0: number, y0: number, x1: number, y1: number): number =>
      Math.max(0, Math.min(x + half, x1) - Math.max(x - half, x0)) * Math.max(0, Math.min(y + box.height, y1) - Math.max(y, y0));
    // The HUD has only zeros before the start, so the start line is more important.
    return 3 * over(kx - r, ky - r, kx + r, ky + r) + over(hud.x, hud.y, hud.x + size.width, hud.y + size.height);
  };
  if (covered(home.x, home.y) === 0) return round(home);

  let best = home;
  let bestCost = Infinity;
  const right = Math.max(width / 2, width - box.width / 2);
  const bottom = Math.max(0, height - box.height);
  for (let y = 0; y <= bottom; y += CELL) {
    for (let x = Math.min(width / 2, box.width / 2); x <= right; x += CELL) {
      // 1 px of distance costs as much as 4 px² that are covered: first a free place, then a near one.
      const cost = covered(x, y) + 4 * Math.hypot(x - home.x, y - home.y);
      if (cost < bestCost) {
        bestCost = cost;
        best = { x, y };
      }
    }
  }
  return round(best);
}
