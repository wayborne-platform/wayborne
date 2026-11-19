import { create } from "zustand";
import { type AdapterState, watchAdapter } from "@/features/adapter";
import {
  type HabitTrend,
  habitTrend,
  habitTripLimit,
  type RollingScore,
  rollingScore,
  rollingWindowStart,
} from "@/features/score";
import { type Cancel, type Clock, type ClockTime, systemClock } from "@/lib/clock";
import {
  type Decision,
  decide,
  nextCheckAt,
  restore,
  type TripEvent,
  type TripState,
} from "./lifecycle";
import { openTripStorage, type TripSummary } from "./storage";

/** How many trips the list shows, as the legacy app does. */
export const recentTripLimit = 40;

/**
 * Trips as storage last answered: the Trips list, and Home's rolling score and habit trend,
 * read together so they never disagree. A storage failure is `failed`, never an empty list.
 * `readAt` is the wall-clock time of that answer, for dating trips relative to today.
 */
export type TripList =
  | { status: "loading" }
  | { status: "failed"; message: string }
  | {
      status: "loaded";
      trips: readonly TripSummary[];
      total: number;
      rolling: RollingScore;
      habits: HabitTrend;
      readAt: number;
    };

/** The list store. Only the recorder writes it. `retry` reloads after a failure. */
const useTripListStore = create<{ list: TripList; retry: () => void }>(() => ({
  list: { status: "loading" },
  retry: () => {},
}));

/**
 * Reads the trips in a component: the Trips list and Home's rolling score and habit trend. It
 * updates when a trip starts, ends, or gains a minute, and when the app opens.
 */
export function useTripList() {
  return useTripListStore((store) => store.list);
}

/** Loads the list again, and when the database never opened, opens it again first. */
export function retryTripList() {
  useTripListStore.getState().retry();
}

/**
 * Whole minutes a trip lasted, rounded, as the legacy list shows it (tripDuration.ts). An open
 * trip has lasted until its newest reading, never until now.
 */
export function tripDurationMinutes(trip: TripSummary) {
  return wholeMinutes(trip.startedAt, trip.status === "ended" ? trip.endedAt : trip.lastSampleAt);
}

function wholeMinutes(from: ClockTime, to: ClockTime) {
  return Math.max(0, Math.round((to - from) / 60_000));
}

/** What the list shows of the trip state: which trip is open and its minutes so far. */
function listKey(state: TripState) {
  if (state.status === "idle") return "idle";
  const { id, startedAt, lastSampleAt } = state.trip;
  return `${id} ${wholeMinutes(startedAt, lastSampleAt)}`;
}

/** The lifecycle event an adapter state is, if any. */
function eventFor(adapter: AdapterState): TripEvent | null {
  switch (adapter.status) {
    case "ready":
      return { type: "reading", adapter: adapter.adapter, reading: adapter.reading };
    case "lost":
    case "disconnected":
      return { type: "adapter-gone" };
    case "connecting":
    case "initialising":
      return null;
  }
}

/** Where a failure leaves the list. */
function fail(message: string, retry: () => void) {
  useTripListStore.setState({ list: { status: "failed", message }, retry });
}

/** One run of the recorder over open storage, or a failed list when storage did not open. */
function run(restart: () => void): Cancel {
  const opened = openTripStorage();
  if (!opened.ok) {
    fail(opened.message, restart);
    return () => {};
  }
  const storage = opened.value;
  const loaded = storage.loadState();
  if (!loaded.ok) {
    fail(loaded.message, restart);
    return () => {};
  }

  let state = loaded.value;
  let clock: Clock = systemClock;
  let cancelCheck: Cancel = () => {};
  let restored = false;

  /**
   * Reads the list and the stored facts of the trips the rolling score and habit trend may count.
   * The 30 day window ends at the adapter clock's now, so a replayed drive is judged on its own
   * timeline.
   */
  const refresh = () => {
    const now = clock.now();
    const page = storage.listTrips(recentTripLimit);
    const scored = storage.scoredTrips(rollingWindowStart(now), habitTripLimit);
    useTripListStore.setState({
      list: !page.ok
        ? { status: "failed", message: page.message }
        : !scored.ok
          ? { status: "failed", message: scored.message }
          : {
              status: "loaded",
              ...page.value,
              rolling: rollingScore(scored.value, now),
              habits: habitTrend(scored.value),
              readAt: Date.now(),
            },
      retry: refresh,
    });
  };

  /** Arms the one pending check, on the current clock, for the state's next deadline. */
  const armCheck = () => {
    cancelCheck();
    const at = nextCheckAt(state);
    cancelCheck =
      at === null
        ? () => {}
        : clock.after(at - clock.now(), () =>
            commit(() => decide(state, { type: "check", now: clock.now() }, storage.mintTripId)),
          );
  };

  /**
   * Writes a decision, then adopts its state. When the writes fail, the state stays where storage
   * is, and the list shows the failure.
   */
  function commit(make: () => Decision) {
    let decision: Decision;
    try {
      decision = make();
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error), refresh);
      return;
    }
    const applied = storage.apply(decision.writes);
    if (!applied.ok) {
      fail(applied.message, refresh);
      return;
    }
    const shown = listKey(state);
    state = decision.state;
    armCheck();
    if (listKey(state) !== shown) refresh();
  }

  const unwatch = watchAdapter((adapter, adapterClock) => {
    const clockChanged = adapterClock !== clock;
    clock = adapterClock;
    if (!restored) {
      restored = true;
      commit(() => restore(state, clock.now()));
      refresh();
    } else if (clockChanged) armCheck();
    const event = eventFor(adapter);
    if (event) commit(() => decide(state, event, storage.mintTripId));
  });

  return () => {
    unwatch();
    cancelCheck();
  };
}

/**
 * Starts the one trip recorder: opens trip storage, settles the trip left open by the last run
 * (resumes it or closes it by the lifecycle rules), then follows the adapter session and records
 * every reading until the returned function stops it. It is the only writer of trips and samples.
 * Call it once at app start; nothing happens on import.
 */
export function startTripRecorder(): Cancel {
  let stop: Cancel = () => {};
  const start = () => {
    stop();
    stop = run(start);
  };
  start();
  return () => stop();
}
