import { segmentIndexAt, type CarState, type Lane, type SimEvent } from '@nightlane/shared';
import { smoothstep, type DriveInput } from './drive.ts';
import type { EffectName, EffectOptions } from './effects.ts';

/** Sound channel of one glider on this device. */
export interface CarSoundOutput {
  /** A short sound of this glider. options.gain is its volume on this device. */
  play(name: EffectName, options?: EffectOptions): void;
  setDrive(input: DriveInput): void;
  setSlip(slip: number, speed: number): void;
  /** Volume of the drive and the slip sound on this device, 0 to 1. */
  setPresence(gain: number): void;
}

/** Where the race sound goes. The sound engine gives one; tests use a fake. */
export interface RaceSoundOutput {
  /** Sounds of the whole race, on each device: start lights and FINISH. */
  play(name: EffectName, options?: EffectOptions): void;
  /** Sound channel of car `index`. The same channel at each call. */
  car(index: number): CarSoundOutput;
  stop(): void;
}

/** A car in this frame, with its volume on this device. */
export interface HeardCar {
  car: CarState;
  lane: Lane;
  /** Top speed of the physics (PhysicsParams.maxSpeed), in mm/s. */
  maxSpeed: number;
  /** Volume on this device, 0 to 1. See presenceAt. */
  presence: number;
  /** Gas held before the start: the glider stands and revs its drive, like at traffic lights. */
  rev?: boolean;
}

/** Slip level for the warning beeps. The squeal starts earlier. */
export const SLIP_BEEP = 0.7;
/** Lamps of the start lights that beep, counted back to the start. */
const LAMPS = 3;
/** A lamp beep that comes later than this after its lamp, in s, is skipped (a long frame), so two beeps never come together. */
const LAMP_LATE = 0.3;

/** Width of the crossfade at the edge of a screen, in mm: half of it on the screen, half outside. */
export const PRESENCE_FADE = 24;

/** Time constants of the revving at the start lights, in s: up with gas, down without. */
const REV_UP = 0.22;
const REV_DOWN = 0.45;
/** At full revving, a rev limiter makes the drive flutter with this rate, in Hz. */
const REV_FLUTTER = 11;
/** A glider in the finish fades out over this time, in s, so that only the gliders that still race are heard. */
export const FINISH_FADE = 1.5;

interface CarChannel {
  out: CarSoundOutput;
  inCrossing: boolean;
  nextBeep: number;
  /** Revving level, 0 to 1, and the time of the last frame. */
  rev: number;
  lastTime: number | null;
  /** Time of the first frame in the finish, or null. */
  finishedAt: number | null;
}

/**
 * Turns the race into sound (KONZEPT.md, section 8.6). Each glider sounds on
 * the device that shows it: a device plays the gliders on its screen, and the
 * sound goes from one phone to the next with the glider. The start lights and
 * FINISH play on all devices. No Web Audio here, so the logic can be tested
 * in Node.
 */
export class RaceSound {
  private lastCount: number | null = null;
  private ended = false;
  private readonly channels = new Map<number, CarChannel>();

  constructor(
    private readonly out: RaceSoundOutput,
    /** Laps of the race, 0 = no end (solo mode). */
    private readonly totalLaps: number,
  ) {}

  /**
   * Call once per frame. time is a clock in seconds, cars the cars by index
   * with their volume on this device, countdown the seconds until the start
   * (0 after the start or without start lights, null in a pause: then no start sound follows).
   */
  frame(time: number, cars: readonly (HeardCar | null)[], countdown: number | null = 0): void {
    this.countdown(countdown);
    for (const [i, channel] of this.channels) if (!cars[i]) channel.out.setPresence(0);
    cars.forEach((heard, i) => {
      if (heard) this.carFrame(time, i, heard);
    });
  }

  /**
   * Events of the simulation since the last call. presence gives the volume
   * of an event on this device, 0 to 1, from the place of the event.
   */
  events(events: readonly SimEvent[], presence: (e: SimEvent) => number, cars: readonly CarState[], maxSpeed: number): void {
    for (const e of events) {
      const gain = presence(e);
      if (!(gain > 0)) continue;
      const out = this.channel(e.car).out;
      if (e.type === 'crash') {
        const level = e.v / maxSpeed;
        // After a collision, the collision sound comes first and the crash plays only its impact loud.
        if (e.collision) out.play('collision', { level, gain });
        out.play('crash', e.collision ? { level, afterCollision: true, gain } : { level, gain });
      } else if (e.type === 'respawn') {
        out.play('respawn', { gain });
      } else {
        out.play(this.lapSound(e.car, cars, e.best), { gain });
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
    this.ended = false;
    for (const channel of this.channels.values()) {
      channel.inCrossing = false;
      channel.nextBeep = 0;
      channel.rev = 0;
      channel.lastTime = null;
      channel.finishedAt = null;
    }
  }

  destroy(): void {
    this.out.stop();
    this.channels.clear();
  }

  private channel(i: number): CarChannel {
    let channel = this.channels.get(i);
    if (!channel) {
      channel = { out: this.out.car(i), inCrossing: false, nextBeep: 0, rev: 0, lastTime: null, finishedAt: null };
      this.channels.set(i, channel);
    }
    return channel;
  }

  private carFrame(time: number, i: number, heard: HeardCar): void {
    // A glider that was never on this screen gets no channel.
    if (!this.channels.has(i) && !(heard.presence > 0)) return;
    const channel = this.channel(i);
    const { car, lane } = heard;
    const out = channel.out;
    const crashed = car.crashTicksLeft > 0;
    const finished = this.totalLaps > 0 && car.laps >= this.totalLaps;
    const speed = Math.min(1, Math.max(0, car.v / heard.maxSpeed));

    // A glider in the finish fades out softly. Its finish sound comes as an event.
    if (finished) channel.finishedAt ??= time;
    else channel.finishedAt = null;
    const presence = heard.presence * (channel.finishedAt === null ? 1 : 1 - smoothstep(0, FINISH_FADE, time - channel.finishedAt));
    out.setPresence(presence);
    const revving = heard.rev === true && !crashed && !finished && !this.ended;
    const rev = this.revLevel(channel, time, revving);
    out.setDrive({ speed, gas: (car.gas || revving) && !finished, power: crashed || this.ended ? 0 : 1, rev });
    const slip = crashed || finished ? 0 : car.slip;
    out.setSlip(slip, speed);

    if (!crashed && slip >= SLIP_BEEP) {
      if (time >= channel.nextBeep) {
        const over = (slip - SLIP_BEEP) / (1 - SLIP_BEEP);
        if (presence > 0) out.play('slipBeep', { level: over, gain: presence });
        channel.nextBeep = time + 0.24 - 0.15 * over;
      }
    } else {
      channel.nextBeep = 0;
    }

    const inside = !crashed && inCrossing(lane, car.s);
    if (inside && !channel.inCrossing && presence > 0) out.play('crossing', { level: speed, gain: presence });
    channel.inCrossing = inside;
  }

  /** Revving level of a car in this frame: it spools up while the gas is held and down after. */
  private revLevel(channel: CarChannel, time: number, revving: boolean): number {
    const dt = channel.lastTime === null ? 0 : Math.min(0.1, Math.max(0, time - channel.lastTime));
    channel.lastTime = time;
    channel.rev += ((revving ? 1 : 0) - channel.rev) * (1 - Math.exp(-dt / (revving ? REV_UP : REV_DOWN)));
    if (channel.rev < 0.001) channel.rev = 0;
    if (!revving || channel.rev < 0.85) return channel.rev;
    // The rev limiter: the drive flutters just under the top.
    return channel.rev - 0.06 * (0.5 + 0.5 * Math.sin(time * 2 * Math.PI * REV_FLUTTER));
  }

  /** Lamp beeps at 3, 2, 1, and a higher tone at the start. */
  private countdown(seconds: number | null): void {
    if (seconds === null) {
      this.lastCount = null;
    } else if (seconds > 0) {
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

  private lapSound(car: number, cars: readonly CarState[], best: boolean): EffectName {
    const c = cars[car];
    const total = this.totalLaps;
    if (!c || total <= 0) return best ? 'bestLap' : 'lap';
    if (c.laps >= total) return finishPlace(car, cars, total) === 1 ? 'win' : 'finish';
    if (c.laps === total - 1) return 'finalLap';
    return best ? 'bestLap' : 'lap';
  }
}

/**
 * Volume of a sound at point (x, y), in mm, on the device that shows rect:
 * 1 on the screen, 0 away from it. Over the edge it fades with equal power,
 * so a glider that goes from one phone to the next does not get quieter.
 */
export function presenceAt(x: number, y: number, rect: { x: number; y: number; w: number; h: number }): number {
  const inside = Math.min(x - rect.x, rect.x + rect.w - x, y - rect.y, rect.y + rect.h - y);
  const t = Math.min(1, Math.max(0, 0.5 + inside / PRESENCE_FADE));
  return Math.sin((t * Math.PI) / 2);
}

/** Volume 1 for car `car` and 0 for all others: one device that plays only this car (solo mode, sound lab). */
export function onlyCar(car: number): (e: SimEvent) => number {
  return (e) => (e.car === car ? 1 : 0);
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
