import { describe, expect, it } from 'vitest';
import {
  createContext,
  createWorld,
  lineLayout,
  lineTrack,
  type CarState,
  type DeviceSetup,
  type Lane,
  type SimEvent,
} from '@nightlane/shared';
import { driveTargets, GLIDER_VOICES, gliderVoice, slipTargets, type DriveInput } from '../src/audio/drive.ts';
import { EFFECT_BUS, EFFECT_NAMES, type EffectName, type EffectOptions } from '../src/audio/effects.ts';
import { VEHICLES } from '../src/game/vehicles.ts';
import {
  finishPlace,
  inCrossing,
  onlyCar,
  FINISH_FADE,
  PRESENCE_FADE,
  presenceAt,
  RaceSound,
  SLIP_BEEP,
  type CarSoundOutput,
  type HeardCar,
  type RaceSoundOutput,
} from '../src/audio/raceSound.ts';
import { DEFAULT_SOUND, parseSoundSettings } from '../src/audio/settings.ts';

interface Played {
  name: EffectName;
  /** Car of the sound, null for a sound of the whole race. */
  car: number | null;
  level: number | undefined;
  gain: number | undefined;
  afterCollision?: boolean;
}

/** Records what the race sound plays. */
class FakeOutput implements RaceSoundOutput {
  played: Played[] = [];
  drives = new Map<number, DriveInput>();
  slips = new Map<number, number>();
  presence = new Map<number, number>();
  stopped = false;
  play(name: EffectName, options?: EffectOptions): void {
    this.record(name, null, options);
  }
  car(index: number): CarSoundOutput {
    return {
      play: (name, options) => this.record(name, index, options),
      setDrive: (input) => this.drives.set(index, input),
      setSlip: (slip) => this.slips.set(index, slip),
      setPresence: (gain) => this.presence.set(index, gain),
    };
  }
  stop(): void {
    this.stopped = true;
  }
  /** Drive and slip of car 0. */
  get drive(): DriveInput | null {
    return this.drives.get(0) ?? null;
  }
  get slip(): number {
    return this.slips.get(0) ?? 0;
  }
  names(): EffectName[] {
    return this.played.map((p) => p.name);
  }
  private record(name: EffectName, car: number | null, options?: EffectOptions): void {
    this.played.push({ name, car, level: options?.level, gain: options?.gain, afterCollision: options?.afterCollision });
  }
}

function lineContext(cars = 2) {
  const devices: DeviceSetup[] = [0, 1, 2].map((tile) => ({ tile, rotation: 0, widthPx: 390, heightPx: 844, mmPerPx: 0.16 }));
  const plan = lineTrack(lineLayout(devices), cars, 0);
  if (!plan.ok) throw new Error(plan.reason);
  return createContext(plan.track, cars, undefined, 5);
}

function car(partial: Partial<CarState> = {}): CarState {
  const ctx = lineContext(1);
  return { ...(createWorld(ctx).cars[0] as CarState), ...partial };
}

describe('sound settings', () => {
  it('uses the defaults for missing or bad data', () => {
    expect(parseSoundSettings(null)).toEqual(DEFAULT_SOUND);
    expect(parseSoundSettings('{bad json')).toEqual(DEFAULT_SOUND);
    expect(parseSoundSettings('"text"')).toEqual(DEFAULT_SOUND);
  });

  it('keeps stored values and clamps the volumes to 0 to 1', () => {
    const s = parseSoundSettings(JSON.stringify({ enabled: false, master: 1.7, drive: -2, effects: 0.3, ui: 'loud' }));
    expect(s).toEqual({ ...DEFAULT_SOUND, enabled: false, master: 1, drive: 0, effects: 0.3 });
  });

  it('drops the old choice of a crash or collision variant', () => {
    expect(parseSoundSettings(JSON.stringify({ crashStyle: 'arcade', collisionStyle: 'shield' }))).toEqual(DEFAULT_SOUND);
  });
});

describe('drive sound', () => {
  it('has one voice for each glider, in the same order', () => {
    expect(GLIDER_VOICES.map((v) => v.name)).toEqual(VEHICLES.map((v) => v.name));
  });

  it('rises in pitch and level with the speed, for all gliders', () => {
    GLIDER_VOICES.forEach((_, i) => {
      const v = gliderVoice(i);
      const slow = driveTargets({ speed: 0.1, gas: true, power: 1 }, v);
      const fast = driveTargets({ speed: 0.9, gas: true, power: 1 }, v);
      expect(fast.freq).toBeGreaterThan(slow.freq * 2);
      expect(fast.whine).toBeGreaterThan(slow.whine);
      expect(fast.air).toBeGreaterThan(slow.air);
      expect(fast.core).toBeGreaterThan(slow.core);
      for (const value of Object.values(fast)) expect(Number.isFinite(value)).toBe(true);
    });
  });

  it('is brighter and louder with gas than without', () => {
    const v = gliderVoice(0);
    const on = driveTargets({ speed: 0.5, gas: true, power: 1 }, v);
    const off = driveTargets({ speed: 0.5, gas: false, power: 1 }, v);
    expect(on.cutoff).toBeGreaterThan(off.cutoff);
    expect(on.core).toBeGreaterThan(off.core);
    expect(on.freq).toBeGreaterThan(off.freq);
  });

  it('keeps a quiet hum at rest and goes silent without power', () => {
    const v = gliderVoice(2);
    const idle = driveTargets({ speed: 0, gas: false, power: 1 }, v);
    expect(idle.core).toBeGreaterThan(0.2);
    expect(idle.air).toBe(0);
    const dead = driveTargets({ speed: 0, gas: true, power: 0 }, v);
    expect(dead.core).toBe(0);
    expect(dead.whine).toBe(0);
    expect(dead.body).toBe(0);
    expect(dead.freq).toBeCloseTo(idle.freq * 0.5 * (1.04 / 0.97), 5);
  });

  it('revs in place: higher pitch and whine, but no air noise', () => {
    GLIDER_VOICES.forEach((_, i) => {
      const v = gliderVoice(i);
      const idle = driveTargets({ speed: 0, gas: true, power: 1 }, v);
      const rev = driveTargets({ speed: 0, gas: true, power: 1, rev: 1 }, v);
      expect(rev.freq).toBeGreaterThan(idle.freq * 2);
      expect(rev.whine).toBeGreaterThan(idle.whine);
      expect(rev.core).toBeGreaterThan(idle.core);
      expect(rev.air).toBe(0);
      // Driving fast is not changed by the revving.
      expect(driveTargets({ speed: 0.9, gas: true, power: 1, rev: 1 }, v)).toEqual(driveTargets({ speed: 0.9, gas: true, power: 1 }, v));
    });
  });

  // Weights from KONZEPT.md, section 8.9, in the order of GLIDER_VOICES.
  const WEIGHTS = [82, 115, 120, 104, 135, 100, 75, 128, 110, 92, 86];

  it('is deeper for a heavier glider', () => {
    expect(WEIGHTS).toHaveLength(GLIDER_VOICES.length);
    const order = GLIDER_VOICES.map((v, i) => ({ base: v.base, weight: WEIGHTS[i] as number })).sort((a, b) => a.weight - b.weight);
    for (let i = 1; i < order.length; i++) expect(order[i]?.base).toBeLessThan(order[i - 1]?.base as number);
    GLIDER_VOICES.forEach((v, i) => {
      const w = WEIGHTS[i] as number;
      expect(Math.abs(v.base - (w <= 100 ? 188 - w : 88 - 1.3 * (w - 100)))).toBeLessThan(2);
    });
  });

  it('gives the gliders a character: heavy ones rumble, one strains, one rattles', () => {
    GLIDER_VOICES.forEach((v, i) => {
      if ((WEIGHTS[i] as number) >= 120) expect(v.rumble).toBeGreaterThanOrEqual(0.5);
      expect(v.sound.length).toBeGreaterThan(5);
    });
    expect(GLIDER_VOICES.find((v) => v.name === 'Mosquito')?.strain).toBeGreaterThanOrEqual(0.8);
    const antares = GLIDER_VOICES.find((v) => v.name === 'Antares');
    expect(antares?.rattle).toBeGreaterThanOrEqual(0.8);
    expect(antares?.pulseWave).toBe('square');
  });

  it('with strain, revs up early, gets harsh with the revs and flutters only near the top', () => {
    const strained = gliderVoice(GLIDER_VOICES.findIndex((v) => v.name === 'Mosquito'));
    const plain = { ...strained, strain: 0 };
    const at = (v: typeof plain, speed: number) => driveTargets({ speed, gas: true, power: 1 }, v);
    expect(at(strained, 0.3).freq).toBeGreaterThan(at(plain, 0.3).freq * 1.2);
    expect(at(strained, 1).freq).toBeCloseTo(at(plain, 1).freq, 5);
    expect(at(strained, 0.9).crunch).toBeGreaterThan(at(strained, 0.4).crunch);
    expect(at(strained, 0.5).flutter).toBe(0);
    expect(at(strained, 1).flutter).toBeGreaterThan(5);
    expect(at(plain, 1).crunch).toBe(0);
    expect(at(plain, 1).flutter).toBe(0);
  });

  it('plays rumble and rattle only for voices that have them, and none without power', () => {
    GLIDER_VOICES.forEach((v, i) => {
      const on = driveTargets({ speed: 0.6, gas: true, power: 1 }, gliderVoice(i));
      expect(on.rumble > 0).toBe(v.rumble > 0);
      expect(on.rattle > 0).toBe(v.rattle > 0);
      const off = driveTargets({ speed: 0.6, gas: true, power: 0 }, gliderVoice(i));
      expect([off.rumble, off.rattle, off.crunch, off.flutter]).toEqual([0, 0, 0, 0]);
    });
  });

  it('keeps a chopping pulse deep at speed, so the rattle does not smooth out', () => {
    const antares = gliderVoice(GLIDER_VOICES.findIndex((v) => v.name === 'Antares'));
    const soft = { ...antares, pulseWave: 'sine' as OscillatorType };
    const fast = (v: typeof antares) => driveTargets({ speed: 1, gas: true, power: 1 }, v).pulseDepth;
    expect(fast(antares)).toBeGreaterThan(antares.pulseDepth * 0.8);
    expect(fast(soft)).toBeCloseTo(antares.pulseDepth * 0.5, 5);
  });

  it('gives each glider its own pitch', () => {
    const pitches = GLIDER_VOICES.map((_, i) => driveTargets({ speed: 0.5, gas: true, power: 1 }, gliderVoice(i)).freq);
    expect(new Set(pitches.map((p) => Math.round(p))).size).toBe(GLIDER_VOICES.length);
    expect(gliderVoice(GLIDER_VOICES.length).name).toBe(GLIDER_VOICES[0]?.name);
  });
});

describe('slip sound', () => {
  it('is silent under 8 % slip and when standing, then grows with the slip meter', () => {
    expect(slipTargets(0.05, 1).squeal).toBe(0);
    expect(slipTargets(0.05, 1).hiss).toBe(0);
    expect(slipTargets(0.8, 0).hiss).toBe(0);
    let last = 0;
    for (let s = 0.1; s <= 1; s += 0.1) {
      const t = slipTargets(s, 1);
      expect(t.hiss).toBeGreaterThan(last);
      last = t.hiss;
    }
  });
});

describe('effects', () => {
  it('has a bus for each sound', () => {
    for (const name of EFFECT_NAMES) expect(['fx', 'ui']).toContain(EFFECT_BUS[name]);
    expect(Object.keys(EFFECT_BUS).sort()).toEqual([...EFFECT_NAMES].sort());
  });
});

describe('race sound', () => {
  const ctx = lineContext();
  const lane = ctx.lanes[0] as Lane;
  const own = (c: CarState): HeardCar[] => [{ car: c, lane, maxSpeed: ctx.params.maxSpeed, presence: 1 }];

  it('beeps for 3, 2, 1 and plays a higher tone at the start', () => {
    const out = new FakeOutput();
    const race = new RaceSound(out, 5);
    const c = car();
    for (let t = 0; t <= 3.5; t += 1 / 60) race.frame(t, own(c), Math.max(0, 3 - t));
    expect(out.names()).toEqual(['countdown', 'countdown', 'countdown', 'go']);
  });

  it('plays no start tone when a pause stops the countdown, and beeps again in the next one', () => {
    const out = new FakeOutput();
    const race = new RaceSound(out, 5);
    for (const left of [3, 2, null, null]) race.frame(0, own(car()), left);
    expect(out.names()).toEqual(['countdown', 'countdown']);
    for (const left of [3, 2, 1, 0]) race.frame(0, own(car()), left);
    expect(out.names()).toEqual(['countdown', 'countdown', 'countdown', 'countdown', 'countdown', 'go']);
    // A race that ends in a pause.
    race.frame(0, own(car()), null);
    race.frame(0, own(car()), 0);
    expect(out.names()).toHaveLength(6);
  });

  it('skips a lamp beep that comes too late after a long frame, so two beeps never come together', () => {
    const out = new FakeOutput();
    const race = new RaceSound(out, 5);
    // Frames at 3.0 s, then a long frame until 1.01 s, then 0.92 s and the start.
    for (const left of [3, 2.98, 1.01, 0.92, 0.5, 0]) race.frame(3 - left, own(car()), left);
    expect(out.names()).toEqual(['countdown', 'countdown', 'go']);
  });

  it('plays no start tone for a device that comes after the start', () => {
    const out = new FakeOutput();
    const race = new RaceSound(out, 5);
    for (let t = 0; t < 1; t += 1 / 60) race.frame(t, own(car()), 0);
    expect(out.names()).toEqual([]);
  });

  it('plays the crossing sound twice per lap, once for each lane crossing', () => {
    expect(lane.swaps).toHaveLength(2);
    const out = new FakeOutput();
    const race = new RaceSound(out, 5);
    let inside = 0;
    for (let s = 0; s < lane.length; s += 1) {
      if (inCrossing(lane, s)) inside++;
      race.frame(s, own(car({ s, v: 250 })));
    }
    expect(inside).toBeGreaterThan(0);
    expect(out.names()).toEqual(['crossing', 'crossing']);
    expect(out.played[0]?.level).toBeCloseTo(250 / ctx.params.maxSpeed, 5);
  });

  it('beeps faster when the slip meter is higher, and not under the warning level', () => {
    const count = (slip: number): number => {
      const out = new FakeOutput();
      const race = new RaceSound(out, 0);
      // On the start straight, away from the crossings.
      for (let t = 0; t < 2; t += 1 / 60) race.frame(t, own(car({ s: 1, v: 200, slip })));
      return out.names().filter((n) => n === 'slipBeep').length;
    };
    expect(count(SLIP_BEEP - 0.05)).toBe(0);
    expect(count(0.75)).toBeGreaterThan(5);
    expect(count(0.98)).toBeGreaterThan(count(0.75));
  });

  it('revs at the start lights while the gas is held, and spools down after', () => {
    const out = new FakeOutput();
    const race = new RaceSound(out, 5);
    const standing = (rev: boolean): HeardCar[] => [{ car: car({ s: 1, v: 0, gas: false }), lane, maxSpeed: 340, presence: 1, rev }];
    let t = 0;
    race.frame(t, standing(false), 3);
    expect(out.drive).toMatchObject({ speed: 0, gas: false, rev: 0 });
    for (; t < 0.15; t += 1 / 60) race.frame(t, standing(true), 3 - t);
    const blip = out.drive?.rev ?? 0;
    expect(blip).toBeGreaterThan(0.2);
    expect(out.drive?.gas).toBe(true);
    for (; t < 1.2; t += 1 / 60) race.frame(t, standing(true), 3 - t);
    expect(out.drive?.rev).toBeGreaterThan(0.75);
    for (; t < 2.4; t += 1 / 60) race.frame(t, standing(false), 3 - t);
    expect(out.drive?.rev).toBeLessThan(0.1);
    expect(out.drive?.gas).toBe(false);
    // No revving without power.
    race.frame(t, [{ car: car({ s: 1, v: 0, crashTicksLeft: 20 }), lane, maxSpeed: 340, presence: 1, rev: true }], 0.5);
    expect(out.drive?.power).toBe(0);
    expect(out.drive?.gas).toBe(false);
  });

  it('fades out a glider in the finish, but not the gliders that still race', () => {
    const out = new FakeOutput();
    const race = new RaceSound(out, 5);
    const cars = (laps: number): HeardCar[] => [
      { car: car({ s: 1, v: 150, gas: false, laps }), lane, maxSpeed: 340, presence: 0.8 },
      { car: car({ s: 1, v: 300, gas: true, laps: 4 }), lane: ctx.lanes[1] as Lane, maxSpeed: 340, presence: 1 },
    ];
    race.frame(10, cars(4));
    expect(out.presence.get(0)).toBe(0.8);
    race.frame(10.1, cars(5));
    expect(out.presence.get(0)).toBeCloseTo(0.8, 5);
    race.frame(10.1 + FINISH_FADE / 2, cars(5));
    expect(out.presence.get(0)).toBeCloseTo(0.4, 5);
    race.frame(10.1 + FINISH_FADE, cars(5));
    expect(out.presence.get(0)).toBe(0);
    race.frame(30, cars(5));
    expect(out.presence.get(0)).toBe(0);
    expect(out.presence.get(1)).toBe(1);
    // A new race starts loud again.
    race.reset();
    race.frame(40, cars(0));
    expect(out.presence.get(0)).toBe(0.8);
  });

  it('turns the drive off during a crash and the gas off in the finish', () => {
    const out = new FakeOutput();
    const race = new RaceSound(out, 5);
    race.frame(0, own(car({ s: 1, v: 200, gas: true, slip: 0.6 })));
    expect(out.drive).toEqual({ speed: 200 / ctx.params.maxSpeed, gas: true, power: 1, rev: 0 });
    expect(out.slip).toBe(0.6);
    race.frame(0.1, own(car({ s: 1, v: 0, gas: false, slip: 1, crashTicksLeft: 50 })));
    expect(out.drive?.power).toBe(0);
    expect(out.slip).toBe(0);
    race.frame(0.2, own(car({ s: 1, v: 100, gas: true, laps: 5 })));
    expect(out.drive).toMatchObject({ gas: false, power: 1 });
    race.raceEnd();
    race.raceEnd();
    race.frame(0.3, own(car({ s: 1, v: 0, laps: 5 })));
    expect(out.drive?.power).toBe(0);
    expect(out.names()).toEqual(['raceEnd']);
    race.destroy();
    expect(out.stopped).toBe(true);
  });

  it('plays crash, respawn and lap sounds only of the cars that the device hears', () => {
    const out = new FakeOutput();
    const race = new RaceSound(out, 3);
    const cars = [car({ laps: 1 }), car({ laps: 1 })];
    const events: SimEvent[] = [
      { type: 'crash', car: 1, s: 10, v: 300 },
      { type: 'crash', car: 0, s: 10, v: 170 },
      { type: 'respawn', car: 0, s: 10 },
      { type: 'crash', car: 0, s: 20, v: 340, collision: true },
      { type: 'lap', car: 1, lapTicks: 300, best: true },
      { type: 'lap', car: 0, lapTicks: 300, best: true },
    ];
    race.events(events, onlyCar(0), cars, 340);
    expect(out.names()).toEqual(['crash', 'respawn', 'collision', 'crash', 'bestLap']);
    expect(out.played[0]?.level).toBeCloseTo(0.5, 5);
    // Only the crash after a collision plays its flight quietly, so the collision sound is clear.
    expect(out.played.map((p) => p.afterCollision === true)).toEqual([false, false, false, true, false]);

    out.played = [];
    race.events([{ type: 'lap', car: 0, lapTicks: 320, best: false }], onlyCar(0), [car({ laps: 1 }), car()], 340);
    race.events([{ type: 'lap', car: 0, lapTicks: 320, best: false }], onlyCar(0), [car({ laps: 2 }), car()], 340);
    expect(out.names()).toEqual(['lap', 'finalLap']);
  });

  it('plays the win for the first place and the finish for the others', () => {
    const out = new FakeOutput();
    const race = new RaceSound(out, 3);
    race.events([{ type: 'lap', car: 0, lapTicks: 300, best: false }], onlyCar(0), [car({ laps: 3, lapStartTick: 900 }), car({ laps: 2 })], 340);
    race.events([{ type: 'lap', car: 1, lapTicks: 300, best: false }], onlyCar(1), [car({ laps: 3, lapStartTick: 900 }), car({ laps: 3, lapStartTick: 950 })], 340);
    expect(out.names()).toEqual(['win', 'finish']);
  });

  it('plays no car sound when the device hears no car', () => {
    const out = new FakeOutput();
    const race = new RaceSound(out, 5);
    race.events([{ type: 'crash', car: 0, s: 1, v: 100 }], () => 0, [car()], 340);
    race.frame(0, [], 0);
    race.frame(0.1, [{ car: car({ s: 1, v: 100, gas: true }), lane, maxSpeed: 340, presence: 0 }], 0);
    expect(out.names()).toEqual([]);
    expect(out.drive).toBeNull();
  });

  it('plays each car with its volume on this device, and fades it out when it leaves the screen', () => {
    const out = new FakeOutput();
    const race = new RaceSound(out, 5);
    const heard = (p0: number, p1: number): HeardCar[] => [
      { car: car({ s: 1, v: 200, gas: true }), lane, maxSpeed: 340, presence: p0 },
      { car: car({ s: 1, v: 300, gas: true }), lane: ctx.lanes[1] as Lane, maxSpeed: 340, presence: p1 },
    ];
    race.frame(0, heard(1, 0));
    // Car 1 was never on this screen: no channel, no drive.
    expect([...out.drives.keys()]).toEqual([0]);
    expect(out.presence.get(0)).toBe(1);
    race.frame(0.1, heard(0.4, 0.8));
    expect(out.presence.get(0)).toBe(0.4);
    expect(out.presence.get(1)).toBe(0.8);
    expect(out.drives.get(1)).toMatchObject({ speed: 300 / 340, gas: true, power: 1 });
    race.frame(0.2, [heard(0, 1)[0] as HeardCar]);
    // A car that is not given at all is silent.
    expect(out.presence.get(1)).toBe(0);
  });

  it('gives each event the volume of its place, and the start lights to all devices', () => {
    const out = new FakeOutput();
    const race = new RaceSound(out, 5);
    for (const left of [3, 2, 1, 0]) race.frame(3 - left, [], left);
    const at: Record<number, number> = { 0: 0.5, 1: 0 };
    race.events(
      [
        { type: 'crash', car: 0, s: 10, v: 170, collision: true },
        { type: 'crash', car: 1, s: 10, v: 170, collision: true },
      ],
      (e) => at[e.car] ?? 0,
      [car(), car()],
      340,
    );
    expect(out.played.map((p) => [p.name, p.car, p.gain])).toEqual([
      ['countdown', null, undefined],
      ['countdown', null, undefined],
      ['countdown', null, undefined],
      ['go', null, undefined],
      ['collision', 0, 0.5],
      ['crash', 0, 0.5],
    ]);
  });
});

describe('sound per device', () => {
  const rect = { x: 0, y: 0, w: 60, h: 130 };

  it('is full on the screen, silent away from it, and fades over the edge', () => {
    expect(presenceAt(30, 65, rect)).toBe(1);
    expect(presenceAt(60 - PRESENCE_FADE / 2, 65, rect)).toBeCloseTo(1, 5);
    expect(presenceAt(60 + PRESENCE_FADE / 2, 65, rect)).toBeCloseTo(0, 5);
    expect(presenceAt(200, 65, rect)).toBe(0);
    expect(presenceAt(60, 65, rect)).toBeCloseTo(Math.SQRT1_2, 5);
  });

  it('keeps the same power when a glider goes to the next phone', () => {
    const next = { x: 60, y: 0, w: 60, h: 130 };
    for (let x = 40; x <= 80; x += 2) {
      const a = presenceAt(x, 65, rect);
      const b = presenceAt(x, 65, next);
      expect(a * a + b * b).toBeCloseTo(1, 5);
    }
  });
});

describe('finish place', () => {
  it('counts the cars that were in the finish earlier, and the lower index on the same tick', () => {
    const cars = [car({ laps: 5, lapStartTick: 100 }), car({ laps: 5, lapStartTick: 90 }), car({ laps: 5, lapStartTick: 100 }), car({ laps: 4 })];
    expect(finishPlace(1, cars, 5)).toBe(1);
    expect(finishPlace(0, cars, 5)).toBe(2);
    expect(finishPlace(2, cars, 5)).toBe(3);
    expect(finishPlace(3, cars, 5)).toBe(0);
  });
});
