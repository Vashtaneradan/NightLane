/**
 * Properties of the gliders (KONZEPT.md, section 8.9). The index is the glider
 * number (PlayerInfo.vehicle), in the order of KONZEPT.md, section 8.8.
 *
 * The values are for the default physics values (DEFAULT_PARAMS). When the
 * physics values change, all gliders change by the same factor: a glider with
 * maxSpeed 372 is 372 / 340 times as fast as the standard glider (Shuriken).
 */
export interface GliderStats {
  /**
   * Weight, the standard glider (Shuriken) has 100. The motor force and the motor
   * brake are divided by weight / 100: a light glider accelerates and brakes faster.
   */
  weight: number;
  /** Top speed in mm/s. */
  maxSpeed: number;
  /** Grip limit on the centerline in mm/s², without the driving aid. */
  grip: number;
  /** Shield points (Body). Each crash and each collision costs one point. */
  shield: number;
}

/** Weight of the standard glider. */
export const STANDARD_WEIGHT = 100;

/** Number of the standard glider (Shuriken). It has the default physics values. */
export const STANDARD_GLIDER = 5;

export const GLIDER_STATS: readonly Readonly<GliderStats>[] = Object.freeze(
  [
    { weight: 82, maxSpeed: 372, grip: 1236, shield: 2 }, //  1 Stiletto: Sprinter
    { weight: 115, maxSpeed: 348, grip: 1316, shield: 4 }, //  2 Pollux: Boxer
    { weight: 120, maxSpeed: 332, grip: 1348, shield: 4 }, //  3 Nightjar: Kurvenjäger
    { weight: 104, maxSpeed: 356, grip: 1284, shield: 4 }, //  4 Redeye: Langstreckler
    { weight: 135, maxSpeed: 364, grip: 1332, shield: 5 }, //  5 Neptune: Urgewalt
    { weight: 100, maxSpeed: 340, grip: 1300, shield: 3 }, //  6 Shuriken: Allrounder
    { weight: 75, maxSpeed: 340, grip: 1252, shield: 1 }, //  7 Mosquito: Blitzstarter
    { weight: 128, maxSpeed: 372, grip: 1316, shield: 4 }, //  8 Hammerhead: Brecher
    { weight: 110, maxSpeed: 316, grip: 1364, shield: 2 }, //  9 Antares: Haftwunder
    { weight: 92, maxSpeed: 332, grip: 1316, shield: 1 }, // 10 Shortcut: Schlitzohr
    { weight: 86, maxSpeed: 324, grip: 1316, shield: 2 }, // 11 Dragonfly: Luftakrobat
  ].map((g) => Object.freeze(g)),
);

/** Copies of the stats of the gliders with these numbers. An unknown number gets the standard glider. */
export function gliderStats(vehicles: readonly number[]): GliderStats[] {
  return vehicles.map((v) => ({ ...(GLIDER_STATS[v] ?? (GLIDER_STATS[STANDARD_GLIDER] as GliderStats)) }));
}
