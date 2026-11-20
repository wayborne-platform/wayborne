import { type Reading, speedInMph } from "@/features/adapter";
import type { Position, PostedMph } from "@/features/location";
import type { PhoneEvent, TurningForce, UnsafeTurn } from "@/features/score";
import type { ClockTime } from "@/lib/clock";

/*
 * The trip lifecycle as pure decisions. Each takes the persisted trip state and one event and
 * returns the next state and the writes that make storage match it. The recorder applies them;
 * nothing here reads a clock or touches storage. Rules and values follow the legacy app
 * (tripSessionGrace.ts, backgroundSessionPolicy.ts, loggingService.ts logData).
 */

/** How long a trip stays open after the adapter was last seen. Back within it, the same trip resumes. */
const adapterGraceMs = 3 * 60_000;
/** An open trip with no reading for this long belongs to a drive that ended while the app was dead. */
const staleAfterMs = 15 * 60_000;
/** An open trip that has not moved for this long is parked. */
const idleAfterMs = 5 * 60_000;
/** Speed at or below which a reading is not movement. */
const idleSpeedMph = 5;

declare const tripId: unique symbol;
/** A trip's identity: 32 lower-case hex digits minted by storage, never any other string. */
export type TripId = string & { readonly [tripId]: true };

/** Narrows a string to a TripId when it has the shape storage mints. */
export function isTripId(text: string): text is TripId {
  return /^[0-9a-f]{32}$/.test(text);
}

/** The trip being recorded or held open, as storage keeps it. */
type OpenTrip = {
  id: TripId;
  /** The transport name of the adapter that produced it. One trip has one adapter. */
  adapter: string;
  startedAt: ClockTime;
  /** The newest reading, written or deduplicated. */
  lastSampleAt: ClockTime;
  /** The newest reading above the idle speed, or null when the trip has not moved yet. */
  lastMovedAt: ClockTime | null;
  /** Whether the newest written sample was at zero speed, so another zero is not written. */
  stopped: boolean;
};

/** The one trip state machine. At most one trip is open; ended trips are history, not state. */
export type TripState =
  | { status: "idle" }
  | { status: "recording"; trip: OpenTrip }
  /** The adapter went away at `suspendedAt` (its last reading). Nothing is recorded until it returns. */
  | { status: "suspended"; trip: OpenTrip; suspendedAt: ClockTime };

/** What happens to the recorder. Every time in an event is on the adapter's clock. */
export type TripEvent =
  /**
   * The adapter session is ready with a new reading. `position` is where the phone was then, or
   * null when no fresh fix was paired with it, and `speedLimit` the posted limit there, or null
   * when none is known or there is no position. `fixAt` is when that position was measured, and
   * `turning` the newest motion reading's turning force, or null when there is none yet.
   */
  | ({ type: "reading"; adapter: string } & Located)
  /** The adapter session was lost or stopped. */
  | { type: "adapter-gone" }
  /** Time passed: a timer fired. */
  | { type: "check"; now: ClockTime };

/**
 * One reading as written. Storage numbers samples within their trip. A sample without a fix has no
 * position or fix time, and a sample without a known limit at its position has no limit. `turning`
 * is the legacy per-sample motion snapshot, of which scoring reads only the turning force.
 */
export type Sample = {
  at: ClockTime;
  speedKmh: number;
  rpm: number;
  throttlePercent: number;
  position: Position | null;
  fixAt: ClockTime | null;
  speedLimit: PostedMph | null;
  turning: TurningForce | null;
};

/** A reading and what the recorder paired with it. */
type Located = {
  reading: Reading;
  position: Position | null;
  fixAt: ClockTime | null;
  speedLimit: PostedMph | null;
  turning: TurningForce | null;
};

/**
 * A record of the trip that is not a sample: a standalone unsafe-turning record or a
 * phone-handling event. Storage keeps them in their own table, in order.
 */
export type DriveEvent = ({ kind: "unsafe-turn" } & UnsafeTurn) | PhoneEvent;

/** A change storage must make. A decision's writes apply in order, all or none. */
export type TripWrite =
  /** Creates the open trip with its first sample, so no trip exists without samples. */
  | { kind: "start"; trip: OpenTrip; sample: Sample }
  /** Moves the open trip's last-seen times, and adds `sample` unless it was deduplicated. */
  | { kind: "record"; trip: OpenTrip; sample: Sample | null }
  | { kind: "suspend"; id: TripId; at: ClockTime }
  | { kind: "resume"; id: TripId }
  | { kind: "end"; id: TripId; at: ClockTime }
  /** Adds a turn or phone event to the open trip. */
  | { kind: "event"; id: TripId; event: DriveEvent };

/** The next state and the writes that get storage there. */
export type Decision = { state: TripState; writes: readonly TripWrite[] };

const unchanged = (state: TripState): Decision => ({ state, writes: [] });

function sampleOf({ reading, position, fixAt, speedLimit, turning }: Located): Sample {
  return {
    at: reading.receivedAt,
    speedKmh: reading.speed.kmh,
    rpm: reading.rpm,
    throttlePercent: reading.throttlePercent,
    position,
    fixAt,
    speedLimit,
    turning,
  };
}

/** Opens a trip on its first reading. `mintId` is only called here. */
function start(adapter: string, located: Located, mintId: () => TripId): Decision {
  const { reading } = located;
  const at = reading.receivedAt;
  const trip: OpenTrip = {
    id: mintId(),
    adapter,
    startedAt: at,
    lastSampleAt: at,
    lastMovedAt: speedInMph(reading.speed) > idleSpeedMph ? at : null,
    stopped: reading.speed.kmh === 0,
  };
  return {
    state: { status: "recording", trip },
    writes: [{ kind: "start", trip, sample: sampleOf(located) }],
  };
}

/** Adds a reading to a recording trip. A zero speed right after a written zero speed is not written. */
function record(trip: OpenTrip, located: Located): Decision {
  const { reading } = located;
  const at = reading.receivedAt;
  const stopped = reading.speed.kmh === 0;
  const duplicate = stopped && trip.stopped;
  const next: OpenTrip = {
    ...trip,
    lastSampleAt: at,
    lastMovedAt: speedInMph(reading.speed) > idleSpeedMph ? at : trip.lastMovedAt,
    stopped,
  };
  return {
    state: { status: "recording", trip: next },
    writes: [{ kind: "record", trip: next, sample: duplicate ? null : sampleOf(located) }],
  };
}

/** Prepends the writes of `first` to `then`, for a decision made of two steps. */
function chain(first: Decision, then: (state: TripState) => Decision): Decision {
  const second = then(first.state);
  return { state: second.state, writes: [...first.writes, ...second.writes] };
}

/** Ends the open trip at `at`. */
function end(trip: OpenTrip, at: ClockTime): Decision {
  return { state: { status: "idle" }, writes: [{ kind: "end", id: trip.id, at }] };
}

/**
 * A reading starts a trip, extends the recording one, or resumes the suspended one when the same
 * adapter is back within the grace period. Otherwise the open trip ends where its adapter was last
 * seen and a new one starts, so one trip never mixes adapters.
 */
function onReading(
  state: TripState,
  { adapter, ...located }: Located & { adapter: string },
  mintId: () => TripId,
): Decision {
  switch (state.status) {
    case "idle":
      return start(adapter, located, mintId);
    case "recording":
      if (state.trip.adapter === adapter) return record(state.trip, located);
      return chain(end(state.trip, state.trip.lastSampleAt), () => start(adapter, located, mintId));
    case "suspended": {
      const { trip, suspendedAt } = state;
      if (trip.adapter === adapter && located.reading.receivedAt - suspendedAt < adapterGraceMs)
        return chain(
          { state: { status: "recording", trip }, writes: [{ kind: "resume", id: trip.id }] },
          () => record(trip, located),
        );
      return chain(end(trip, suspendedAt), () => start(adapter, located, mintId));
    }
  }
}

/**
 * The next state for one event, in the foreground. `mintId` makes the id of a trip that starts.
 * Losing the adapter suspends the recording trip; a check past the grace period ends a suspended
 * trip at the drop, never at the moment the check ran.
 */
export function decide(state: TripState, event: TripEvent, mintId: () => TripId): Decision {
  switch (event.type) {
    case "reading":
      return onReading(state, event, mintId);
    case "adapter-gone":
      if (state.status !== "recording") return unchanged(state);
      // Stamped at the last reading: the adapter was last seen then, not when the loss was noticed.
      return {
        state: { status: "suspended", trip: state.trip, suspendedAt: state.trip.lastSampleAt },
        writes: [{ kind: "suspend", id: state.trip.id, at: state.trip.lastSampleAt }],
      };
    case "check":
      if (state.status === "suspended" && event.now - state.suspendedAt >= adapterGraceMs)
        return end(state.trip, state.suspendedAt);
      return unchanged(state);
  }
}

/**
 * Where an open trip that no longer describes a drive in progress at `now` ends: at its last
 * movement when it has been parked 5 minutes, else at its last reading when that is 15 minutes
 * old. Null while the trip is current (utils/backgroundSessionPolicy.ts openSessionIsCurrent and
 * decideBackgroundSample's close). Checked at launch and on a background delivery.
 */
export function staleEnd(trip: OpenTrip, now: ClockTime) {
  const lastMovedAt = trip.lastMovedAt ?? trip.lastSampleAt;
  if (now - lastMovedAt >= idleAfterMs) return lastMovedAt;
  return now - trip.lastSampleAt >= staleAfterMs ? trip.lastSampleAt : null;
}

/**
 * Whether an open trip still describes a drive in progress at `now`: a reading under 15 minutes
 * old and movement under 5 (utils/backgroundSessionPolicy.ts openSessionIsCurrent). The phone
 * handling gate asks it when no reading was recorded in this run.
 */
export function openTripIsCurrent(trip: OpenTrip, now: ClockTime) {
  return staleEnd(trip, now) === null;
}

/**
 * What a launching app does with the trip storage left open, at `now`. No adapter session
 * survives a relaunch, so a trip left recording is stale (no reading for 15 minutes, or parked
 * for 5) and ends at its last movement or last reading, or else counts as dropped at its last
 * reading. A dropped trip then follows the grace rule. Never starts a trip.
 */
export function restore(state: TripState, now: ClockTime): Decision {
  if (state.status !== "recording") return decide(state, { type: "check", now }, refuseMint);
  const endsAt = staleEnd(state.trip, now);
  if (endsAt !== null) return end(state.trip, endsAt);
  return chain(decide(state, { type: "adapter-gone" }, refuseMint), (dropped) =>
    decide(dropped, { type: "check", now }, refuseMint),
  );
}

/** The mint for decisions that cannot start a trip. Reaching it is a bug in this module. */
function refuseMint(): never {
  throw new Error("A trip cannot start without a reading.");
}

/** When the recorder must next send a check: the end of a suspended trip's grace period. */
export function nextCheckAt(state: TripState) {
  return state.status === "suspended" ? state.suspendedAt + adapterGraceMs : null;
}
