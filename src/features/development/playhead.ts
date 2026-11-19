import type { Clock, ClockTime } from "@/lib/clock";

/**
 * Where a replayed drive is: the drive second at the clock's now. The replay transport and the
 * replay location read the same playhead, so the car's telemetry and its position stay in step.
 * The second is negative when a pinned replay is read before its drive has begun.
 */
export type Playhead = {
  clock: Clock;
  /** The drive second now, fractional. */
  second(): number;
  /**
   * Puts the drive at its start second now, the first time it is called, unless the start is
   * pinned to a clock time. A reconnect finds the car where it has got to.
   */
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
  let begun = false;
  return {
    clock,
    second: () => startSecond + (clock.now() - origin) / 1000,
    begin() {
      if (begun) return;
      begun = true;
      origin = startAt ?? clock.now();
    },
  };
}

/**
 * The index of the sample a drive shows at drive second `second`, for samples every `intervalMs`.
 * Before the first second it is 0: the car stands as it does at the first sample, parked with the
 * ignition on. Past the last sample it is out of range, and the car goes silent.
 */
export function sampleIndex(second: number, intervalMs: number) {
  return Math.max(0, Math.floor((second * 1000) / intervalMs));
}
