import { nextCheckAt, type TripId, type TripState, type TripSummary } from "@/features/drive";
import type { Miles } from "@/features/location";
import type { Band, Score } from "@/features/score";
import { type ClockTime, isClockTime } from "@/lib/clock";

/*
 * What the iOS Live Activity for a trip in progress should do, as pure decisions, in the shape of
 * the drive feature's lifecycle and background policy. The owner (owner.ts) feeds them the trip
 * state, whether the app is on screen, the activity it holds and the trip list, and carries out
 * the steps through the platform host. Every time here is on the app clock; the owner converts the
 * times it hands to iOS.
 */

/** Content changes other than the phase wait this long after the last update. */
const minUpdateGapMs = 30_000;
/** Unchanged recording content is sent again this long after the last update, only to renew the stale date. */
const renewAfterMs = 60_000;
/** iOS shows the activity as out of date this long after the last update it was promised one by. */
const staleAfterMs = 90_000;
/** How long the finished activity stays on the Lock Screen after it ends. */
const finishedForMs = 15 * 60_000;

/**
 * What the activity shows. `recording` counts up from the trip start with the distance and event
 * count so far; `held` counts down from the adapter drop to the end of the grace period; `finished`
 * shows the stored score (null for a trip with nothing to score), length, distance and events.
 */
export type ActivityContent =
  | {
      phase: "recording";
      tripId: TripId;
      startedAt: ClockTime;
      distance: Miles | null;
      events: number;
    }
  | { phase: "held"; tripId: TripId; droppedAt: ClockTime; heldUntil: ClockTime }
  | {
      phase: "finished";
      tripId: TripId;
      score: Score | null;
      band: Band["name"] | null;
      minutes: number;
      distance: Miles | null;
      events: number;
    };

/**
 * The activity the owner holds: its ActivityKit id, the trip it belongs to, what it last showed and
 * when that was sent. `content` is null for an activity adopted from an earlier run, whose content
 * this run never saw, so the next decision sends it fresh.
 */
export type CurrentActivity = {
  id: string;
  tripId: TripId;
  content: ActivityContent | null;
  updatedAt: ClockTime | null;
};

/**
 * One thing to do. `start` and `update` carry the content and the time after which iOS may mark it
 * out of date. `end` ends the held activity with the finished content, kept on the Lock Screen
 * until `dismissAt`, or with no content and removed at once when the trip is not in the list.
 */
export type ActivityStep =
  | { kind: "start"; content: ActivityContent; staleAt: ClockTime | null }
  | { kind: "update"; content: ActivityContent; staleAt: ClockTime | null }
  | {
      kind: "end";
      content: Extract<ActivityContent, { phase: "finished" }> | null;
      dismissAt: ClockTime | null;
    };

/**
 * What a decision reads. `trips` is null while the list is loading or failed. `refused` is the
 * trip whose start the platform refused since the app last came on screen, or null.
 */
export type ActivityInput = {
  state: TripState;
  trips: readonly TripSummary[] | null;
  visible: boolean;
  current: CurrentActivity | null;
  refused: TripId | null;
  now: ClockTime;
};

/**
 * When iOS may mark content out of date: 90 s after an update while recording, so a killed app
 * cannot leave a ticking "Recording"; 90 s after the grace period ends while held, since nothing
 * refreshes a held trip before then; never once finished.
 */
function staleAt(content: ActivityContent, now: ClockTime) {
  switch (content.phase) {
    case "recording":
      return toClockTime(now + staleAfterMs);
    case "held":
      return toClockTime(content.heldUntil + staleAfterMs);
    case "finished":
      return null;
  }
}

/** A sum of clock times as a ClockTime. A finite sum of finite times always is one. */
function toClockTime(ms: number) {
  if (!isClockTime(ms)) throw new Error(`${ms} is not a time.`);
  return ms;
}

/** The event count the list shows for a trip: its score's events, or none for an unscored trip. */
function eventsOf(trip: TripSummary | undefined) {
  return trip?.score.kind === "scored" ? trip.score.eventCount : 0;
}

/** The open trip's content now. Its distance and events are the list's, which the recorder keeps. */
function openContent(
  state: Exclude<TripState, { status: "idle" }>,
  trips: readonly TripSummary[] | null,
): ActivityContent {
  const { trip } = state;
  if (state.status === "suspended")
    return {
      phase: "held",
      tripId: trip.id,
      droppedAt: state.suspendedAt,
      heldUntil: toClockTime(nextCheckAt(state) ?? state.suspendedAt),
    };
  const listed = trips?.find(({ id }) => id === trip.id);
  return {
    phase: "recording",
    tripId: trip.id,
    startedAt: trip.startedAt,
    distance: listed?.distance ?? null,
    events: eventsOf(listed),
  };
}

/** The finished content of an ended trip as the list shows it, or null when it is not listed. */
function finishedContent(
  tripId: TripId,
  trips: readonly TripSummary[] | null,
  minutesOf: (trip: TripSummary) => number,
) {
  const trip = trips?.find(({ id, status }) => id === tripId && status === "ended");
  if (!trip) return null;
  return {
    phase: "finished",
    tripId,
    score: trip.score.kind === "scored" ? trip.score.score : null,
    band: trip.score.kind === "scored" ? trip.score.band.name : null,
    minutes: minutesOf(trip),
    distance: trip.distance,
    events: eventsOf(trip),
  } satisfies ActivityContent;
}

/** Whether two contents show the same thing. */
function sameContent(a: ActivityContent, b: ActivityContent) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The steps for one moment, in order. An activity whose trip is no longer the open one ends with
 * that trip's finished content (from the list, which already holds its stored score) and a 15
 * minute dismissal. With a trip open and no activity, one starts, but only while the app is on
 * screen, since iOS refuses a start from the background, and not for a trip whose start was
 * refused since the app last came on screen (Live Activities turned off in Settings, or any other
 * refusal): that trip is tried again only after the app leaves the screen and comes back, while a
 * new trip gets one fresh attempt. The open trip's activity follows its state at once when the
 * phase changes (recording, held); otherwise it is sent again at most every 30 s, when its
 * distance or events changed, or while recording when the last update is 60 s old and its stale
 * date needs renewing (a held trip's stale date is fixed past its grace). Nothing is ever sent for
 * a clock tick: iOS draws the timer and countdown.
 * `minutesOf` is how the list words a trip's length.
 */
export function decideActivity(
  { state, trips, visible, current, refused, now }: ActivityInput,
  minutesOf: (trip: TripSummary) => number,
): readonly ActivityStep[] {
  const steps: ActivityStep[] = [];
  let held = current;
  if (held && (state.status === "idle" || state.trip.id !== held.tripId)) {
    const content = finishedContent(held.tripId, trips, minutesOf);
    steps.push({
      kind: "end",
      content,
      dismissAt: content === null ? null : toClockTime(now + finishedForMs),
    });
    held = null;
  }
  if (state.status === "idle") return steps;
  const content = openContent(state, trips);
  if (!held) {
    if (visible && refused !== state.trip.id)
      steps.push({ kind: "start", content, staleAt: staleAt(content, now) });
    return steps;
  }
  const shown = held.content;
  const since = held.updatedAt === null ? Infinity : now - held.updatedAt;
  const due =
    shown === null ||
    shown.phase !== content.phase ||
    (since >= minUpdateGapMs &&
      (!sameContent(shown, content) || (content.phase === "recording" && since >= renewAfterMs)));
  if (due) steps.push({ kind: "update", content, staleAt: staleAt(content, now) });
  return steps;
}

/** The activity this app last started, as the owner stores it: its id and its trip. */
export type ActivityRecord = { activity: string; trip: TripId };

/**
 * What to do at launch with the activities iOS kept from an earlier run (`survivors`, their ids):
 * adopt the one the stored record says belongs to the trip open now, and end every other one at
 * once, so a banner never says "Recording" for a trip that is over. Run once, on the first trip
 * state the recorder publishes, which is the state after it settled storage.
 */
export function settleSurvivors(
  survivors: readonly string[],
  record: ActivityRecord | null,
  state: TripState,
): { adopt: CurrentActivity | null; end: readonly string[] } {
  const keep =
    record !== null && state.status !== "idle" && record.trip === state.trip.id
      ? survivors.find((id) => id === record.activity)
      : undefined;
  return {
    adopt:
      keep === undefined || record === null
        ? null
        : { id: keep, tripId: record.trip, content: null, updatedAt: null },
    end: survivors.filter((id) => id !== keep),
  };
}
