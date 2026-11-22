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
 * Promise hops the clock waits after firing a timer before it fires the next one in the same
 * batch. A timer's action resolves promises whose chains set the next timers (the adapter
 * session's command queue takes under ten hops); every hop lets each waiting chain take a step,
 * so those timers are set, and ordered, before the clock picks the next one.
 */
const settleHops = 64;
/** The longest a batch of due timers holds the JS thread before it lets a frame through. */
const batchMs = 8;

/**
 * A clock for a sped-up replay. It reads as a clock `speed` times faster than the wall clock that
 * read `reading` (default `from`) at wall time `from`, so clocks made later with the same
 * arguments start at or past it, even in another process. From there it is a simulation clock:
 * its timers fire one at a time in due order, and its time moves only to the due time of the
 * timer that fires. A timer is due in real time when that faster clock reaches it. Android runs
 * JS timers only on frame callbacks, so every timer already due fires in one batch, settling the
 * promise chains each one starts before the next, and a late batch catches up instead of slowing
 * the replay. Real time never stretches or reorders its time. Speed 1 reading `from` is the wall
 * clock.
 */
export function acceleratedClock(speed: number, from: number, reading = from): Clock {
  if (speed === 1 && reading === from) return systemClock;
  let current = reading + (Date.now() - from) * speed;
  /** Pending timers, earliest due first, ties in the order they were set. */
  const pending: { due: number; action: () => void }[] = [];
  let cancelWait: Cancel = () => {};
  let firing = false;

  /** The wall time at which the faster clock reads `due`. */
  const wallTimeOf = (due: number) => from + (due - reading) / speed;

  /** Fires every pending timer whose wall time has come, for at most `batchMs`, then waits again. */
  const fireDue = async () => {
    firing = true;
    const stopAt = Date.now() + batchMs;
    try {
      for (
        let next = pending[0];
        next && wallTimeOf(next.due) <= Date.now() && Date.now() < stopAt;
        next = pending[0]
      ) {
        pending.shift();
        current = Math.max(current, next.due);
        next.action();
        for (let hop = 0; hop < settleHops; hop += 1) await Promise.resolve();
      }
    } finally {
      firing = false;
      waitForNext();
    }
  };

  /** Waits in real time for the earliest pending timer, unless a batch is already firing. */
  const waitForNext = () => {
    cancelWait();
    const next = pending[0];
    if (!next || firing) return;
    const timer = setTimeout(() => void fireDue(), Math.max(0, wallTimeOf(next.due) - Date.now()));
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

/**
 * A converter from times on `clock` to wall-clock epoch milliseconds, for handing times to the OS,
 * which only knows the wall clock (an iOS Live Activity timer). It measures the offset once, so
 * times converted together keep their exact distance. The identity on the system clock, where a
 * ClockTime already is wall time. On a sped-up replay clock it keeps distances from now but not the
 * replay's rate, so a system-drawn timer there runs at real speed.
 */
export function toWallTime(clock: Clock) {
  const shift = Date.now() - clock.now();
  return (at: ClockTime) => at + shift;
}

/** The wall clock. Everything outside a dev replay runs on it. */
export const systemClock: Clock = {
  now: () => toClockTime(Date.now()),
  after(ms, action) {
    const timer = setTimeout(action, Math.max(0, ms));
    return () => clearTimeout(timer);
  },
};
