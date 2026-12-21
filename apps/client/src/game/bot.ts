import { carBaseGrip, carWeightFactor, laneGrip, segmentIndexAt, trackScale, type CarState, type SimContext } from '@nightlane/shared';

/**
 * Simple computer driver for the debug mode. It gives gas only when it can
 * still brake down to the curve speed of the next curves.
 * caution < 1 means the bot stays under the grip limit. i is the car index:
 * car i drives on lane i.
 */
export function botGas(ctx: SimContext, car: CarState, caution: number, i = car.lane): boolean {
  if (car.crashTicksLeft > 0) return false;
  const lane = ctx.lanes[car.lane];
  if (!lane) return false;
  const p = ctx.params;
  const decel = p.brakeDrag * carWeightFactor(ctx, i) + p.rollDrag;
  const grip = carBaseGrip(ctx, i, car);
  // A smaller track (zoom < 1) has shorter distances and lower speeds.
  const zoom = trackScale(ctx.track);
  for (let x = 0; x <= 300 * zoom; x += 4 * zoom) {
    const seg = segmentIndexAt(lane, (car.s + x) % lane.length);
    const k = Math.abs(lane.curvature[seg] ?? 0);
    if (k === 0) continue;
    const allowed = Math.sqrt((caution * laneGrip(p, lane, seg, car.assist, grip, zoom)) / k);
    if (car.v > allowed + decel * x - 8 * zoom) return false;
  }
  return true;
}
