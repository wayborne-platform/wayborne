import type { Clock, ClockTime } from "@/lib/clock";

/**
 * Where a replayed drive is: the drive second at the clock's now. The replay transport and the
 * replay location read the same playhead, so the car's telemetry and its position stay in step.
 */
export type Playhead = {
  clock: Clock;
  /** The drive second now, fractional. */
  second(): number;
  /** Puts the drive at its start second now, unless the start is pinned to a clock time. */
  begin(): void;
};

/**
 * A playhead at `startSecond` when the clock reads `startAt`, or, when `startAt` is null, at the
 * moment `begin` is called (the adapter connecting).
 */
export function createPlayhead(
  clock: Clock,
  startSecond: number,
  startAt: ClockTime | null,
): Playhead {
  let origin = startAt ?? clock.now();
  return {
    clock,
    second: () => startSecond + (clock.now() - origin) / 1000,
    begin() {
      origin = startAt ?? clock.now();
    },
  };
}
