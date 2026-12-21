import { crashTicks, curvatureAt, distance, segmentIndexAt, TICK_RATE, trackScale, type CarState, type Lane, type SimContext, type TrackGeometry } from '@nightlane/shared';
import type { CarVisual } from './renderer.ts';

/** Speed of the flight after a crash decays with this rate (1/s). Display only. */
const FLIGHT_DECAY = 3;
const SPARK_TIME = 0.35;
const RESPAWN_BLINK = 0.45;
/** Distance between two points of the light trail along the lane, in mm. */
const TRAIL_STEP = 2.5;
/** Distance from the car center to the rear, in mm at zoom 1 (KONZEPT.md, section 7.6). */
const CAR_REAR = 4.5;

/**
 * Turns the simulation state of a car into what the renderer shows: position,
 * light trail and the flight after a crash. Used by the single-device
 * prototype and by the race over many devices.
 */
export class CarPresenter {
  private sparked: boolean[] = [];
  /** Lane distance of the last light trail point of each car. */
  private trailDist: number[] = [];
  /** Distance from the car center to the rear on this track, in mm. */
  private readonly rear: number;

  constructor(
    private readonly ctx: SimContext,
    private readonly geo: TrackGeometry,
  ) {
    this.rear = CAR_REAR * trackScale(geo.track);
  }

  reset(): void {
    this.sparked = this.ctx.lanes.map(() => false);
    this.trailDist = this.ctx.lanes.map(() => Number.NaN);
  }

  /** Call at a crash, so the next flight makes sparks again. */
  crashed(car: number): void {
    this.sparked[car] = false;
  }

  /**
   * Position and look of a car in this frame.
   * d is the shown lane distance (laps · lane length + s), alpha the part of the next tick.
   */
  visual(car: CarState, i: number, d: number, alpha: number): CarVisual {
    const lane = this.ctx.lanes[car.lane] as Lane;
    const braking = !car.gas && car.v > 20;

    if (car.crashTicksLeft === 0) {
      return {
        pose: this.geo.lanePose(lane, d),
        under: this.under(lane, d),
        alpha: 1,
        slip: car.slip,
        gas: car.gas,
        braking,
        trail: true,
        trailPoints: this.trailPoints(lane, i, d),
        damaged: car.damaged,
      };
    }

    const total = crashTicks(this.ctx.params);
    const t = Math.max(0, (total - car.crashTicksLeft + alpha) / TICK_RATE);
    const remaining = car.crashTicksLeft / TICK_RATE;
    // The flight starts where the car left the track (car.s). The respawn is at
    // crashS: the same place after a slip, just after the crossing after a collision.
    const start = this.geo.lanePose(lane, car.s);

    // In the last moment before the respawn, the car blinks at the respawn point.
    if (remaining < RESPAWN_BLINK) {
      const on = Math.floor(t * 14) % 2 === 0;
      this.trailDist[i] = distance(this.ctx, car) - TRAIL_STEP;
      return { pose: this.geo.lanePose(lane, car.crashS), alpha: on ? 0.9 : 0.15, slip: 0, gas: false, braking: false, trail: false, trailPoints: [] };
    }

    // The car flies out on the tangent and spins (KONZEPT.md, section 4.2 and 8.3).
    const flown = (car.crashV * (1 - Math.exp(-FLIGHT_DECAY * t))) / FLIGHT_DECAY;
    const k = curvatureAt(lane, car.s);
    const spinDir = k >= 0 ? -1 : 1;
    const pose = {
      x: start.x + flown * Math.cos(start.heading),
      y: start.y + flown * Math.sin(start.heading),
      heading: start.heading + spinDir * 4 * (1 - Math.exp(-3 * t)),
    };
    let sparks: { x: number; y: number } | undefined;
    if (!this.sparked[i] && t >= SPARK_TIME) {
      this.sparked[i] = true;
      sparks = { x: pose.x, y: pose.y };
    }
    const fade = Math.min(1, Math.max(0, (remaining - RESPAWN_BLINK) / 0.3));
    // During the flight one trail point per frame is sufficient.
    const rear = { x: pose.x - this.rear * Math.cos(pose.heading), y: pose.y - this.rear * Math.sin(pose.heading) };
    return { pose, alpha: fade, slip: 0.6, gas: false, braking: false, trail: fade > 0.5, trailPoints: [rear], sparks };
  }

  /** Point where a car that leaves lane position s with speed v hits the ground, in mm: there the sparks fly. */
  impactPoint(lane: Lane, s: number, v: number): { x: number; y: number } {
    const start = this.geo.lanePose(lane, s);
    const flown = (v * (1 - Math.exp(-FLIGHT_DECAY * SPARK_TIME))) / FLIGHT_DECAY;
    return { x: start.x + flown * Math.cos(start.heading), y: start.y + flown * Math.sin(start.heading) };
  }

  /** True when lane position d is on the lower diagonal of a bridge (diagonal a), which goes under the bridge. */
  private under(lane: Lane, d: number): boolean {
    const crossing = this.geo.track.crossing;
    if (!crossing?.bridge) return false;
    let pos = d % lane.length;
    if (pos < 0) pos += lane.length;
    return segmentIndexAt(lane, pos) === crossing.a;
  }

  /** Light trail points along the lane since the last frame, so the trail follows the curves at each frame rate. */
  private trailPoints(lane: Lane, i: number, d: number): { x: number; y: number; under: boolean }[] {
    const last = this.trailDist[i] ?? Number.NaN;
    const points: { x: number; y: number; under: boolean }[] = [];
    let from = Number.isNaN(last) || d < last || d - last > 80 ? d - TRAIL_STEP : last;
    from = Math.floor(from / TRAIL_STEP) * TRAIL_STEP;
    for (let x = from + TRAIL_STEP; x <= d; x += TRAIL_STEP) {
      const p = this.geo.lanePose(lane, x - this.rear);
      points.push({ x: p.x, y: p.y, under: this.under(lane, x - this.rear) });
      this.trailDist[i] = x;
    }
    return points;
  }
}
