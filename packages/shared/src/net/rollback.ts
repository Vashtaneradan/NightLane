/**
 * Rollback on the client (KONZEPT.md, section 3.3).
 *
 * The device applies its own input at once. When an input of another device
 * comes late, the device goes back to the saved state before that tick and
 * calculates the ticks again. For this it keeps the states of the last ticks.
 */
import { hashWorld } from '../sim/hash.ts';
import { cloneWorld, step, type SimContext, type SimEvent, type WorldState } from '../sim/world.ts';
import { InputTimeline } from './inputs.ts';
import type { InputChange } from './protocol.ts';

/** Saved states: 240 ticks = 2 s. Much more than the 100 ms tolerance of the server plus the network time. */
export const HISTORY_TICKS = 240;

/**
 * Most ticks for one call of advanceTo. Prevents a long freeze after the tab
 * was in the background. The next calls continue from there.
 */
const MAX_STEPS = 600;

export type ApplyResult = 'ok' | 'resync';

export class RollbackSim {
  state: WorldState;
  readonly inputs: InputTimeline;
  private readonly history: (WorldState | undefined)[] = new Array(HISTORY_TICKS);
  /** Highest tick that was simulated. Events of ticks up to here were already reported. */
  private maxTick: number;
  /** Number of rollbacks since the start. */
  rollbacks = 0;
  /** Ticks calculated again because of rollbacks. */
  resimTicks = 0;

  constructor(
    readonly ctx: SimContext,
    start: WorldState,
  ) {
    this.state = cloneWorld(start);
    this.inputs = new InputTimeline(start.cars.length);
    this.maxTick = start.tick;
  }

  get tick(): number {
    return this.state.tick;
  }

  /** Simulate up to tick target. Returns the events of ticks that were not simulated before. */
  advanceTo(target: number): SimEvent[] {
    const events: SimEvent[] = [];
    let steps = 0;
    while (this.state.tick < target && steps < MAX_STEPS) {
      const tick = this.state.tick;
      this.history[tick % HISTORY_TICKS] = cloneWorld(this.state);
      const tickEvents = step(this.ctx, this.state, this.inputs.gasVector(tick));
      if (this.state.tick > this.maxTick) {
        this.maxTick = this.state.tick;
        events.push(...tickEvents);
      } else {
        this.resimTicks++;
      }
      steps++;
    }
    this.inputs.prune(this.state.tick - HISTORY_TICKS);
    return events;
  }

  /**
   * Add or change an input. When it affects a tick before the current tick,
   * go back and calculate again up to the current tick.
   * Returns 'resync' when the needed state is no longer saved.
   */
  apply(change: InputChange): ApplyResult {
    const first = this.inputs.set(change);
    if (first >= this.state.tick) return 'ok';
    const saved = this.saved(first);
    if (!saved) return 'resync';
    const target = this.state.tick;
    this.state = cloneWorld(saved);
    this.rollbacks++;
    this.advanceTo(target);
    return 'ok';
  }

  /**
   * Go back to tick, because the race stops there. The events after this tick
   * come again when the race goes on. Returns 'resync' when the state is no
   * longer saved.
   */
  rewindTo(tick: number): ApplyResult {
    if (tick >= this.state.tick) return 'ok';
    const saved = this.saved(tick);
    if (!saved) return 'resync';
    this.state = cloneWorld(saved);
    this.maxTick = tick;
    return 'ok';
  }

  /**
   * Take over a state from the server (after a hash difference or a
   * reconnect), then calculate again up to the current tick, at most to stopAt.
   */
  load(state: WorldState, inputs: readonly InputChange[], stopAt = Infinity): void {
    const target = Math.min(stopAt, Math.max(this.state.tick, state.tick));
    for (const change of inputs) this.inputs.set(change);
    this.history.fill(undefined);
    this.state = cloneWorld(state);
    this.advanceTo(target);
    this.maxTick = Math.min(this.maxTick, Math.max(target, state.tick));
  }

  /** Saved state at tick, or the current state. */
  saved(tick: number): WorldState | undefined {
    if (tick === this.state.tick) return this.state;
    const s = this.history[((tick % HISTORY_TICKS) + HISTORY_TICKS) % HISTORY_TICKS];
    return s && s.tick === tick ? s : undefined;
  }

  /** Hash of the state at tick, or null when that state is not saved. */
  hashAt(tick: number): string | null {
    const s = this.saved(tick);
    return s ? hashWorld(s, this.ctx.params, this.ctx.gliders) : null;
  }
}
