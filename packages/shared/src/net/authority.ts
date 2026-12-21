/**
 * Simulation on the server. The server decides about positions, crashes and
 * lap times (KONZEPT.md, section 3.4).
 *
 * The server keeps one final state. It is TOLERANCE_TICKS behind the current
 * time, so all inputs that arrive in time have a tick at or after the final
 * state, and the server never needs a rollback. An input that comes later is
 * moved to the earliest tick that is still open.
 */
import { hashWorld } from '../sim/hash.ts';
import { cloneWorld, step, type SimContext, type SimEvent, type WorldState } from '../sim/world.ts';
import { InputTimeline } from './inputs.ts';
import { MAX_FUTURE_TICKS, type InputChange } from './protocol.ts';

export class AuthoritySim {
  state: WorldState;
  readonly inputs: InputTimeline;
  /** Inputs that were moved to a later tick, since the start. */
  moved = 0;
  /** Order number of the last accepted input. */
  private order = 0;

  constructor(
    readonly ctx: SimContext,
    start: WorldState,
  ) {
    this.state = cloneWorld(start);
    this.inputs = new InputTimeline(start.cars.length);
  }

  get tick(): number {
    return this.state.tick;
  }

  /**
   * Accept an input from a device. nowTick is the current tick of the server.
   * In a pause, stopAt is the tick where the race stops: an input after it
   * moves back to it.
   * Returns the input with its final tick, which goes to all devices.
   */
  accept(car: number, tick: number, gas: boolean, seq: number, nowTick: number, stopAt = Infinity): InputChange {
    let t = Number.isFinite(tick) ? Math.floor(tick) : nowTick;
    // Not too far in the future (a device with a wrong clock). In the countdown a
    // release counts at tick 1, so a press in the countdown stays a false start.
    const limit = Math.min(stopAt, Math.max(nowTick + MAX_FUTURE_TICKS, 1));
    if (t > limit) t = limit;
    // The inputs of one car stay in order.
    const last = this.inputs.lastTick(car);
    if (t < last) t = last;
    // Too late: the earliest tick that is still open.
    if (t < this.state.tick) t = this.state.tick;
    if (t !== Math.floor(tick)) this.moved++;
    const change: InputChange = { car, tick: t, gas, seq, n: ++this.order };
    this.inputs.set(change);
    return change;
  }

  /** Make the state final up to tick target. Returns the events. */
  advanceTo(target: number): SimEvent[] {
    const events: SimEvent[] = [];
    while (this.state.tick < target) {
      events.push(...step(this.ctx, this.state, this.inputs.gasVector(this.state.tick)));
    }
    this.inputs.prune(this.state.tick);
    return events;
  }

  hash(): string {
    return hashWorld(this.state, this.ctx.params, this.ctx.gliders);
  }

  /** Inputs that still matter from the final state on, for a snapshot. */
  pendingInputs(): InputChange[] {
    return this.inputs.from(this.state.tick);
  }
}
