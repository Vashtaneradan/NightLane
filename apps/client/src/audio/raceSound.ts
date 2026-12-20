import { segmentIndexAt, type CarState, type Lane, type SimEvent } from '@nightlane/shared';
import type { DriveInput } from './drive.ts';
import type { EffectName, EffectOptions } from './effects.ts';

/** Where the race sound goes. The sound engine gives one; tests use a fake. */
export interface RaceSoundOutput {
  play(name: EffectName, options?: EffectOptions): void;
  setDrive(input: DriveInput): void;
  setSlip(slip: number, speed: number): void;
  stop(): void;
}

/** The own car in this frame. */
export interface OwnCar {
  car: CarState;
  lane: Lane;
  /** Top speed of the physics (PhysicsParams.maxSpeed), in mm/s. */
  maxSpeed: number;
}

/** Slip level for the warning beeps. The squeal starts earlier. */
export const SLIP_BEEP = 0.7;
/** Lamps of the start lights that beep, counted back to the start. */
const LAMPS = 3;
/** A lamp beep that comes later than this after its lamp, in s, is skipped (a long frame), so two beeps never come together. */
const LAMP_LATE = 0.3;

/**
 * Turns the race of the own car into sound (KONZEPT.md, section 8.6). Each
 * device plays only its own car, so the table gets a spatial sound.
 * No Web Audio here, so the logic can be tested in Node.
 */
export class RaceSound {
  private lastCount: number | null = null;
  private inCrossing = false;
  private nextBeep = 0;
  private ended = false;

  constructor(
    private readonly out: RaceSoundOutput,
    /** Laps of the race, 0 = no end (solo mode). */
    private readonly totalLaps: number,
  ) {}

  /**
   * Call once per frame. time is a clock in seconds, countdown the seconds
   * until the start (0 after the start or without start lights).
   */
  frame(time: number, own: OwnCar | null, countdown = 0): void {
    this.countdown(countdown);
    if (!own) return;
    const { car, lane } = own;
    const crashed = car.crashTicksLeft > 0;
    const finished = this.totalLaps > 0 && car.laps >= this.totalLaps;
    const speed = Math.min(1, Math.max(0, car.v / own.maxSpeed));

    this.out.setDrive({ speed, gas: car.gas && !finished, power: crashed || this.ended ? 0 : 1 });
    const slip = crashed || finished ? 0 : car.slip;
    this.out.setSlip(slip, speed);

    if (!crashed && slip >= SLIP_BEEP) {
      if (time >= this.nextBeep) {
        const over = (slip - SLIP_BEEP) / (1 - SLIP_BEEP);
        this.out.play('slipBeep', { level: over });
        this.nextBeep = time + 0.24 - 0.15 * over;
      }
    } else {
      this.nextBeep = 0;
    }

    const inside = !crashed && inCrossing(lane, car.s);
    if (inside && !this.inCrossing) this.out.play('crossing', { level: speed });
    this.inCrossing = inside;
  }

  /** Events of the simulation since the last call. Only the own car makes sound. */
  events(events: readonly SimEvent[], own: number, cars: readonly CarState[], maxSpeed: number): void {
    if (own < 0) return;
    for (const e of events) {
      if (e.car !== own) continue;
      if (e.type === 'crash') {
        // After a collision, the collision sound comes first and the crash plays only its impact loud.
        if (e.collision) this.out.play('collision', { level: e.v / maxSpeed });
        this.out.play('crash', e.collision ? { level: e.v / maxSpeed, afterCollision: true } : { level: e.v / maxSpeed });
      } else if (e.type === 'respawn') {
        this.out.play('respawn');
      } else {
        this.out.play(this.lapSound(own, cars, e.best));
      }
    }
  }

  /** The race is over on all devices: FINISH, then the drive goes off. */
  raceEnd(): void {
    if (this.ended) return;
    this.ended = true;
    this.out.play('raceEnd');
  }

  /** New race on the same track (solo mode). */
  reset(): void {
    this.lastCount = null;
    this.inCrossing = false;
    this.nextBeep = 0;
    this.ended = false;
  }

  destroy(): void {
    this.out.stop();
  }

  /** Lamp beeps at 3, 2, 1, and a higher tone at the start. */
  private countdown(seconds: number): void {
    if (seconds > 0) {
      const n = Math.ceil(seconds);
      if (n !== this.lastCount) {
        this.lastCount = n;
        if (n <= LAMPS && n - seconds <= LAMP_LATE) this.out.play('countdown');
      }
    } else if (this.lastCount !== null && this.lastCount > 0) {
      this.lastCount = 0;
      this.out.play('go');
    }
  }

  private lapSound(own: number, cars: readonly CarState[], best: boolean): EffectName {
    const car = cars[own];
    const total = this.totalLaps;
    if (!car || total <= 0) return best ? 'bestLap' : 'lap';
    if (car.laps >= total) return finishPlace(own, cars, total) === 1 ? 'win' : 'finish';
    if (car.laps === total - 1) return 'finalLap';
    return best ? 'bestLap' : 'lap';
  }
}

/** True when lane position s is in a lane crossing (KONZEPT.md, section 7.5). */
export function inCrossing(lane: Lane, s: number): boolean {
  if (lane.swaps.length === 0) return false;
  const seg = segmentIndexAt(lane, s);
  return lane.swaps.some((z) => seg >= z.from && seg <= z.to);
}

/** Place of a car in the finish, in the order of the finish ticks, like the labels on the track. 0 = not in the finish. */
export function finishPlace(car: number, cars: readonly CarState[], totalLaps: number): number {
  const me = cars[car];
  if (!me || me.laps < totalLaps) return 0;
  let place = 1;
  cars.forEach((c, i) => {
    if (i === car || c.laps < totalLaps) return;
    if (c.lapStartTick < me.lapStartTick || (c.lapStartTick === me.lapStartTick && i < car)) place++;
  });
  return place;
}
