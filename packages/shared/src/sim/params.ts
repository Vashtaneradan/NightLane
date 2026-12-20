/**
 * Physics parameters. The defaults are start values for tuning in M0.
 * Units: mm, s, mm/s, mm/s².
 */

/** Simulation ticks per second (KONZEPT.md, section 3.1). */
export const TICK_RATE = 120;
export const DT = 1 / TICK_RATE;

export interface PhysicsParams {
  /** Motor force as acceleration at v = 0, in mm/s². */
  motorAccel: number;
  /** Top speed of the motor, in mm/s. */
  maxSpeed: number;
  /** Rolling resistance, in 1/s. Always active. */
  rollDrag: number;
  /** Motor brake when gas is off, in 1/s. */
  brakeDrag: number;
  /** Grip limit for the lateral acceleration v² · κ on the centerline, in mm/s². */
  grip: number;
  /**
   * Grip balance between the lanes, 0 to 1 (KONZEPT.md, section 4.4).
   * 0 = real physics: the inner lane is tighter and the car leaves the track earlier.
   * 1 = the grip grows with the lane curvature: all lanes have the same curve speed.
   */
  laneBalance: number;
  /**
   * Driving aid (KONZEPT.md, section 4.2): extra grip in mm/s² for a car that
   * often leaves the track. The car gets this value at an aid level of 100 %.
   * 0 = no driving aid.
   */
  assistMax: number;
  /** Aid level added for each crash, 0 to 1. */
  assistUp: number;
  /** Aid level removed for each lap without a crash, 0 to 1. */
  assistDown: number;
  /** Fill rate of the slip meter per second, for each 100 % over the grip limit. */
  slipFill: number;
  /** Drain rate of the slip meter per second when the car is under the grip limit. */
  slipDrain: number;
  /** Time from crash to respawn, in seconds. */
  crashTime: number;
  /** A damaged glider has this part of its top speed (KONZEPT.md, section 8.9). */
  damageSpeed: number;
  /** A damaged glider has this part of its grip. */
  damageGrip: number;
  /** Laps without a crash that repair a damaged glider. */
  repairLaps: number;
}

export const DEFAULT_PARAMS: Readonly<PhysicsParams> = Object.freeze({
  motorAccel: 900,
  maxSpeed: 340,
  rollDrag: 0.15,
  brakeDrag: 3,
  grip: 1300,
  laneBalance: 1,
  assistMax: 100,
  assistUp: 0.25,
  assistDown: 0.25,
  slipFill: 5,
  slipDrain: 2,
  crashTime: 1.5,
  damageSpeed: 0.9,
  damageGrip: 0.9,
  repairLaps: 2,
});

/** Description of each parameter, for the debug panel. */
export const PARAM_INFO: Record<keyof PhysicsParams, { label: string; min: number; max: number; step: number }> = {
  motorAccel: { label: 'Motorkraft (mm/s²)', min: 100, max: 3000, step: 10 },
  maxSpeed: { label: 'Höchstgeschw. (mm/s)', min: 100, max: 1000, step: 5 },
  rollDrag: { label: 'Rollwiderstand (1/s)', min: 0, max: 2, step: 0.01 },
  brakeDrag: { label: 'Motorbremse (1/s)', min: 0, max: 10, step: 0.05 },
  grip: { label: 'Haftgrenze (mm/s²)', min: 200, max: 5000, step: 10 },
  laneBalance: { label: 'Spurausgleich (0–1)', min: 0, max: 1, step: 0.05 },
  assistMax: { label: 'Fahrhilfe max. (mm/s²)', min: 0, max: 500, step: 10 },
  assistUp: { label: 'Hilfe pro Abflug (0–1)', min: 0, max: 1, step: 0.05 },
  assistDown: { label: 'Hilfe weg pro Runde (0–1)', min: 0, max: 1, step: 0.05 },
  slipFill: { label: 'Rutschen füllt (1/s)', min: 0.5, max: 30, step: 0.1 },
  slipDrain: { label: 'Rutschen leert (1/s)', min: 0, max: 10, step: 0.05 },
  crashTime: { label: 'Abflug-Pause (s)', min: 0.3, max: 4, step: 0.05 },
  damageSpeed: { label: 'Angeschlagen: Tempo (×)', min: 0.5, max: 1, step: 0.01 },
  damageGrip: { label: 'Angeschlagen: Grip (×)', min: 0.5, max: 1, step: 0.01 },
  repairLaps: { label: 'Reparatur nach Runden', min: 1, max: 5, step: 1 },
};
