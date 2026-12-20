import { laneGrip, segmentIndexAt, type CarState, type SimContext } from '@nightlane/shared';

/**
 * Simple computer driver for the debug mode. It gives gas only when it can
 * still brake down to the curve speed of the next curves.
 * caution < 1 means the bot stays under the grip limit.
 */
export function botGas(ctx: SimContext, car: CarState, caution: number): boolean {
  if (car.crashTicksLeft > 0) return false;
  const lane = ctx.lanes[car.lane];
  if (!lane) return false;
  const p = ctx.params;
  const decel = p.brakeDrag + p.rollDrag;
  for (let x = 0; x <= 300; x += 4) {
    const seg = segmentIndexAt(lane, (car.s + x) % lane.length);
    const k = Math.abs(lane.curvature[seg] ?? 0);
    if (k === 0) continue;
    const allowed = Math.sqrt((caution * laneGrip(p, lane, seg, car.assist)) / k);
    if (car.v > allowed + decel * x - 8) return false;
  }
  return true;
}
