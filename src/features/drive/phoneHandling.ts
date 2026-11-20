import type { Position } from "@/features/location";
import type { PhoneEventKind } from "@/features/score";
import { type ClockTime, isClockTime } from "@/lib/clock";
import type { DriveEvent } from "./lifecycle";

/*
 * The phone-handling detector as pure decisions, ported from services/distractionService.ts,
 * services/distractionRuntimeState.ts, utils/distractionPolicy.ts and the event write in
 * services/loggingService.ts logPhoneHandlingEvent. The recorder keeps the state in memory for
 * one trip and starts it empty when a trip ends, as the legacy detector reset its runtime state.
 */

/** Speed at or above which the car is moving fast enough to matter (MIN_DISTRACTION_SPEED_MPH). */
const minSpeedMph = 10;
/** How long a speed reading still describes the present (SPEED_SAMPLE_TTL_MS). */
const speedFreshMs = 60_000;
/** Minimum gap between two recorded events, so one act is recorded once (DISTRACTION_DEBOUNCE_MS). */
const debounceMs = 30_000;
/** How long an event may wait for the recorder before it is dropped (PENDING_DISTRACTION_TTL_MS). */
const pendingMs = 120_000;
/** How far from an event in time the last fix may be and still place it (PHONE_HANDLING_FIX_TTL_MS). */
const fixFreshMs = 60_000;

/** A fix and when it was measured. */
type TimedFix = { position: Position; at: ClockTime };

/**
 * What the detector remembers during one trip: the newest speed, when the last event was
 * recorded, events raised while the trip could not take them, and the fix of the newest recorded
 * reading (the legacy session's lastFix).
 */
export type PhoneState = {
  lastSpeed: { mph: number; at: ClockTime } | null;
  lastEventAt: ClockTime | null;
  pending: readonly { kind: PhoneEventKind; at: ClockTime }[];
  lastFix: TimedFix | null;
};

/** The state at app start and after a trip ends. */
export const freshPhoneState: PhoneState = {
  lastSpeed: null,
  lastEventAt: null,
  pending: [],
  lastFix: null,
};

/**
 * Where the drive stands when a transition happens. `underway` is the legacy gate's first half:
 * a recorder live in this run or an open trip that is still current. `writable` is a trip
 * recording now, which can take an event at once; otherwise the event waits.
 */
export type DriveNow = { underway: boolean; writable: boolean };

/** The next state and the events to write to the open trip. */
type PhoneStep = { state: PhoneState; events: readonly DriveEvent[] };

/** Which event a lifecycle transition raises (distractionPolicy.ts DISTRACTION_REASONS). */
const kindOf = {
  left: "left-the-app",
  returned: "returned-to-the-app",
  opened: "opened-while-driving",
} as const satisfies Record<"left" | "returned" | "opened", PhoneEventKind>;

/** An event at the fix when it is within 60 s of it either way, else with no position. */
function placed(kind: PhoneEventKind, at: ClockTime, fix: TimedFix | null): DriveEvent {
  return {
    kind,
    at,
    position: fix !== null && Math.abs(at - fix.at) <= fixFreshMs ? fix.position : null,
  };
}

/**
 * Whether a drive is underway for a phone event at `at`: the trip gate first, then a speed
 * reading at most 60 s old decides, at 10 mph or more; with none the gate alone answers
 * (distractionPolicy.ts isDrivingForDistraction).
 */
function isDriving(state: PhoneState, at: ClockTime, drive: DriveNow) {
  if (!drive.underway) return false;
  const speed = state.lastSpeed;
  if (speed !== null && at - speed.at >= 0 && at - speed.at <= speedFreshMs)
    return speed.mph >= minSpeedMph;
  return true;
}

/**
 * A lifecycle transition at `at`. It raises an event when a drive is underway and 30 s have
 * passed since the last recorded one; a recording trip takes it at once, at the last fix when
 * that is within 60 s, otherwise it waits for the next reading (distractionRuntimeState.ts
 * raiseDistractionEvent). Preserved oddities: only this app's own transitions are seen, and
 * leaving and returning are recorded but never scored.
 */
export function onTransition(
  state: PhoneState,
  transition: keyof typeof kindOf,
  at: ClockTime,
  drive: DriveNow,
): PhoneStep {
  if (!isDriving(state, at, drive)) return { state, events: [] };
  if (state.lastEventAt !== null && at - state.lastEventAt < debounceMs)
    return { state, events: [] };
  const kind = kindOf[transition];
  const next = { ...state, lastEventAt: at };
  if (drive.writable) return { state: next, events: [placed(kind, at, state.lastFix)] };
  return { state: { ...next, pending: [...state.pending, { kind, at }] }, events: [] };
}

/**
 * A reading recorded at `at` with the fix the recorder had then. It becomes the newest speed,
 * writes the waiting events still within 120 s at the previous reading's fix, then keeps this
 * reading's fix (distractionService.ts reportDrivingSpeed runs before loggingService.ts logData
 * sets lastFix). The recorder calls it only for readings a recording trip takes.
 */
export function onReading(
  state: PhoneState,
  reading: { mph: number; at: ClockTime; fix: TimedFix | null },
): PhoneStep {
  const events = state.pending
    .filter(({ at }) => reading.at - at <= pendingMs)
    .map(({ kind, at }) => placed(kind, at, state.lastFix));
  return {
    state: {
      ...state,
      lastSpeed: { mph: reading.mph, at: reading.at },
      pending: [],
      lastFix: reading.fix ?? state.lastFix,
    },
    events,
  };
}

/**
 * The state moved by `offset` ms, for when the recorder's clock changes under it (a dev replay
 * taking over after launch). Every remembered time keeps its age, so an event raised at launch
 * stays seconds old on the new clock.
 */
export function rebasePhoneState(state: PhoneState, offset: number): PhoneState {
  const shift = (at: ClockTime): ClockTime => {
    const moved = at + offset;
    if (!isClockTime(moved)) throw new Error(`${offset} ms cannot move a time.`);
    return moved;
  };
  return {
    lastSpeed: state.lastSpeed && { ...state.lastSpeed, at: shift(state.lastSpeed.at) },
    lastEventAt: state.lastEventAt === null ? null : shift(state.lastEventAt),
    pending: state.pending.map((event) => ({ ...event, at: shift(event.at) })),
    lastFix: state.lastFix && { ...state.lastFix, at: shift(state.lastFix.at) },
  };
}
