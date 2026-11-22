import type { ClockTime } from "@/lib/clock";
import type { BackgroundService } from "./background";
import { nextCheckAt, staleEnd, type TripState } from "./lifecycle";

/*
 * What one background location delivery does about the open trip, as a pure decision, ported
 * from utils/backgroundSessionPolicy.ts decideBackgroundSample. The recorder asks it with
 * `recorderLive`; a JS context the recorder never started in (a headless launch) asks it without,
 * from the stored state alone.
 */

/** What a delivery does (legacy BACKGROUND_SAMPLE_ACTIONS). */
export type DeliveryAction =
  /** Background recording is off, or no trip is open: drop the delivery. */
  | { action: "ignore" }
  /** The recorder runs in this JS context and owns the trip: it takes one step. */
  | { action: "append" }
  /** A current trip is open in storage but no recorder runs here to read the car. */
  | { action: "resume" }
  /**
   * End the open trip at `at`: a suspended trip whose adapter grace ran out ends at the drop, a
   * stale one at its last movement or last reading. Opens nothing.
   */
  | { action: "close"; at: ClockTime; reason: "grace-expired" | "stale" };

/**
 * The legacy rule in order: nothing while background recording is off; a live recorder takes the
 * delivery whatever the trip's state, since it holds the trip in memory; otherwise no open trip
 * is nothing, a suspended trip closes at its drop once the 3 minute grace is over and is left
 * alone inside it (a delivery never lifts a suspension), and a recording trip closes when stale
 * or parked and is resumed while current.
 */
export function decideBackgroundDelivery({
  enabled,
  recorderLive,
  state,
  now,
}: {
  enabled: boolean;
  recorderLive: boolean;
  state: TripState;
  now: ClockTime;
}): DeliveryAction {
  if (!enabled) return { action: "ignore" };
  if (recorderLive) return { action: "append" };
  switch (state.status) {
    case "idle":
      return { action: "ignore" };
    case "suspended": {
      const graceEnds = nextCheckAt(state);
      return graceEnds !== null && now >= graceEnds
        ? { action: "close", at: state.suspendedAt, reason: "grace-expired" }
        : { action: "ignore" };
    }
    case "recording": {
      const endsAt = staleEnd(state.trip, now);
      return endsAt === null
        ? { action: "resume" }
        : { action: "close", at: endsAt, reason: "stale" };
    }
  }
}

/**
 * Why the recorder looks at the location service: `changed` when the setting changes, a trip
 * opens or closes, or the recorder starts; `returned` when the app comes back on screen.
 */
export type ServiceCause = "changed" | "returned";

/**
 * Whether to start or stop the location service, or leave it, given what it is, whether it is
 * `wanted` (the setting is on and a trip is open) and the `cause`. Not wanted, it stops. Wanted, a
 * change starts it unless it runs, so turning the setting on or a new trip always tries again. A
 * return to the screen starts it only after one `app-not-on-screen` failure that has not been
 * retried: Android refused because the app was covered or away, which coming back fixes. Any other
 * failure, or a retry that failed, waits for the next change, so returning never starts it over
 * and over. A start that fails on return is the retry (`retried`); one that fails on a change is not.
 */
export function decideBackgroundService(
  service: BackgroundService,
  wanted: boolean,
  cause: ServiceCause,
): "start" | "stop" | "keep" {
  if (!wanted) return service.status === "not-wanted" ? "keep" : "stop";
  switch (service.status) {
    case "running":
    case "starting":
      return "keep";
    case "not-wanted":
      return "start";
    case "failed":
      return cause === "changed" || (service.reason === "app-not-on-screen" && !service.retried)
        ? "start"
        : "keep";
  }
}
