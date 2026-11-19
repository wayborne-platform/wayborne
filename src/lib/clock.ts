declare const clockTime: unique symbol;

/**
 * A moment on the app clock, in epoch milliseconds. In production the app clock is the wall clock;
 * during a sped-up dev replay it runs faster, so a ClockTime is never mixed with `Date.now()`.
 */
export type ClockTime = number & { readonly [clockTime]: true };

/** Narrows a finite number of epoch milliseconds to a ClockTime. Rows and clocks pass through it. */
export function isClockTime(ms: number): ms is ClockTime {
  return Number.isFinite(ms);
}

/** Cancels a pending `after`. Safe to call more than once or after it fired. */
export type Cancel = () => void;

/**
 * The source of time for the adapter session, the replay transport and the trip recorder.
 * `now` reads it; `after` runs `action` once `ms` of this clock's time has passed.
 */
export type Clock = {
  now(): ClockTime;
  after(ms: number, action: () => void): Cancel;
};

/** Converts epoch milliseconds read from a clock into a ClockTime, refusing a broken clock. */
function toClockTime(ms: number) {
  if (!isClockTime(ms)) throw new Error(`The clock returned ${ms}, which is not a time.`);
  return ms;
}

/**
 * A clock for a sped-up replay. It starts where a clock `speed` times faster than the wall clock,
 * reading `reading` (default `from`) at wall time `from`, would be now, so clocks made later with
 * the same arguments start at or past it, even in another process. From there it is a simulation
 * clock: its timers fire one at a time in due order, and its time moves only to the due time of
 * the timer that fires. Each waits `1 / speed` of its remaining time in real time. Android
 * delivers JS timers on frame boundaries, so short real waits run late; that slows the replay in
 * real time but never stretches or reorders its time. Speed 1 reading `from` is the wall clock.
 */
export function acceleratedClock(speed: number, from: number, reading = from): Clock {
  if (speed === 1 && reading === from) return systemClock;
  let current = reading + (Date.now() - from) * speed;
  /** Pending timers, earliest due first, ties in the order they were set. */
  const pending: { due: number; action: () => void }[] = [];
  let cancelWait: Cancel = () => {};

  /** Waits in real time for the earliest pending timer. */
  const waitForNext = () => {
    cancelWait();
    const next = pending[0];
    if (!next) return;
    const timer = setTimeout(
      () => {
        pending.shift();
        current = Math.max(current, next.due);
        waitForNext();
        next.action();
      },
      (next.due - current) / speed,
    );
    cancelWait = () => clearTimeout(timer);
  };

  return {
    now: () => toClockTime(current),
    after(ms, action) {
      const timer = { due: current + Math.max(0, ms), action };
      const index = pending.findIndex((other) => other.due > timer.due);
      pending.splice(index === -1 ? pending.length : index, 0, timer);
      if (pending[0] === timer) waitForNext();
      return () => {
        const at = pending.indexOf(timer);
        if (at === -1) return;
        pending.splice(at, 1);
        if (at === 0) waitForNext();
      };
    },
  };
}

/** The wall clock. Everything outside a dev replay runs on it. */
export const systemClock: Clock = {
  now: () => toClockTime(Date.now()),
  after(ms, action) {
    const timer = setTimeout(action, Math.max(0, ms));
    return () => clearTimeout(timer);
  },
};
