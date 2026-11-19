import type { Cancel, Clock } from "@/lib/clock";
import { distanceBetween, type Position } from "./geo";
import type { Fix } from "./source";

declare const postedMph: unique symbol;

/**
 * A posted US speed limit in mph: a whole multiple of 5 from 5 to 85, the only values the legacy
 * lookup accepts (services/speedLimitService.ts normalizePostedMph). Stored samples hold one.
 */
export type PostedMph = number & { readonly [postedMph]: true };

/** Narrows a number to a posted limit when the legacy acceptance rule takes it. */
export function isPostedMph(value: number): value is PostedMph {
  return Number.isInteger(value) && value >= 5 && value <= 85 && value % 5 === 0;
}

/** What a lookup learned about the road: its posted limit, or nothing. A failure is `unknown`. */
export type PostedLimit = { kind: "known"; mph: PostedMph } | { kind: "unknown" };

/** The answer for a road with no limit, or a lookup that failed. */
export const unknownLimit: PostedLimit = { kind: "unknown" };

/**
 * Where posted limits come from: the limit of the road under a fix. Implementations remember the
 * fixes they were given, so a lookup can match the recent trace. They resolve `unknown` for every
 * failure and never reject. The device's asks a public Valhalla server; the development feature
 * answers from a fixture.
 */
export type SpeedLimits = { limitAt(fix: Fix): Promise<PostedLimit> };

/** The wait after a lookup finishes before the next one starts (screens/LiveScreen.tsx SPEED_LIMIT_REFRESH_MS). */
const refreshMs = 5_000;

/**
 * How far from where a lookup was asked its answer still holds (utils/speedLimitReading.ts
 * SPEED_LIMIT_READING_RADIUS_METERS). There is no time limit: a limit holds until the next lookup
 * answers or the car is more than 60 m from where it was asked.
 */
const readingRadiusMetres = 60;

/** The newest answer and the position the lookup was asked for. */
type Reading = { position: Position; limit: PostedLimit };

/** A running follower: the limit at a position now, and how to stop it. */
export type LimitFollower = { limitAt: (position: Position | null) => PostedLimit; stop: Cancel };

/**
 * Looks up the limit at the latest fix now and again 5 s of `clock` after each lookup finishes,
 * as the legacy Live screen did, until stopped. `limitAt` gives the newest answer while the
 * position is within 60 m of where it was asked, else `unknown`
 * (utils/speedLimitReading.ts speedLimitAtCoordinate). A lookup with no fix yet waits for the
 * next turn. `onAnswer` runs after each answer. An answer that arrives after `stop` is dropped.
 */
export function followSpeedLimits(
  clock: Clock,
  limits: SpeedLimits,
  latestFix: () => Fix | null,
  onAnswer: () => void,
): LimitFollower {
  let reading: Reading | null = null;
  let stopped = false;
  let cancelNext: Cancel = () => {};

  const run = async () => {
    try {
      const fix = latestFix();
      if (fix === null) return;
      const limit = await limits.limitAt(fix);
      if (stopped) return;
      reading = { position: fix.position, limit };
      onAnswer();
    } finally {
      if (!stopped) cancelNext = clock.after(refreshMs, () => void run());
    }
  };
  void run();

  return {
    limitAt(position) {
      if (position === null || reading === null) return unknownLimit;
      return distanceBetween(position, reading.position) <= readingRadiusMetres
        ? reading.limit
        : unknownLimit;
    },
    stop() {
      stopped = true;
      cancelNext();
    },
  };
}
