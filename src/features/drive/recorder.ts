import { create } from "zustand";
import { type AdapterState, type Reading, watchAdapter } from "@/features/adapter";
import {
  type Fix,
  type PostedLimit,
  type Position,
  unknownLimit,
  watchLocation,
} from "@/features/location";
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
import { resolvePendingPlaces } from "./places";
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

/**
 * The oldest a fix may be and still place a reading. The legacy app stamped every reading with
 * the latest fix however old it was; its foreground watch delivers one every 10 s or 10 m, so
 * three missed fixes mean the position is no longer where the car is.
 */
const fixFreshMs = 30_000;

/**
 * Where the car was for a reading: the latest fix when it came at or before the reading and is
 * at most 30 s older, else null. A repeated stale fix adds no distance, so this only decides
 * which samples carry a position.
 */
function positionAt(reading: Reading, fix: Fix | null) {
  if (fix === null) return null;
  const age = reading.receivedAt - fix.at;
  return age >= 0 && age <= fixFreshMs ? fix.position : null;
}

/**
 * The lifecycle event an adapter state is, if any, with the reading paired with `fix` and the
 * posted limit `limitAt` gives at that position.
 */
function eventFor(
  adapter: AdapterState,
  fix: Fix | null,
  limitAt: (position: Position | null) => PostedLimit,
): TripEvent | null {
  switch (adapter.status) {
    case "ready": {
      const position = positionAt(adapter.reading, fix);
      const limit = limitAt(position);
      return {
        type: "reading",
        adapter: adapter.adapter,
        reading: adapter.reading,
        position,
        speedLimit: limit.kind === "known" ? limit.mph : null,
      };
    }
    case "waiting":
    case "unavailable":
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
  let stopped = false;
  /** The running location watch, with its posted limits, and the clock it runs on, while a trip records. */
  let location: { watch: ReturnType<typeof watchLocation>; clock: Clock } | null = null;
  let latestFix: Fix | null = null;
  /** Whether a place pass runs, and whether another was asked for meanwhile. */
  let naming: "idle" | "running" | "again" = "idle";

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
   * Watches location, and with it the posted limits, exactly while a trip records, on the current
   * clock, and forgets the last fix when it stops, so a fix never outlives the drive it came from.
   */
  const followLocation = () => {
    const wanted = state.status === "recording";
    if (location && (!wanted || location.clock !== clock)) {
      location.watch.stop();
      location = null;
      latestFix = null;
    }
    if (wanted && !location)
      location = {
        watch: watchLocation(clock, (fix) => {
          latestFix = fix;
        }),
        clock,
      };
  };

  /**
   * Names the places of ended trips in the background, one pass at a time, and shows the list
   * again when a pass stored any. Asked again mid-pass, it runs once more after.
   */
  const nameTrips = () => {
    if (naming !== "idle") {
      naming = "again";
      return;
    }
    naming = "running";
    void resolvePendingPlaces(storage)
      .then((stored) => {
        if (stored > 0 && !stopped) refresh();
      })
      .catch((error: unknown) => console.warn("Could not name trips:", error))
      .finally(() => {
        const again = naming === "again";
        naming = "idle";
        if (again && !stopped) nameTrips();
      });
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
    followLocation();
    if (listKey(state) !== shown) refresh();
    if (decision.writes.some(({ kind }) => kind === "end")) nameTrips();
  }

  const unwatch = watchAdapter((adapter, adapterClock) => {
    const clockChanged = adapterClock !== clock;
    clock = adapterClock;
    if (!restored) {
      restored = true;
      commit(() => restore(state, clock.now()));
      refresh();
      nameTrips();
    } else if (clockChanged) {
      armCheck();
      followLocation();
    }
    const event = eventFor(
      adapter,
      latestFix,
      (position) => location?.watch.limitAt(position) ?? unknownLimit,
    );
    if (event) commit(() => decide(state, event, storage.mintTripId));
  });

  return () => {
    stopped = true;
    unwatch();
    cancelCheck();
    location?.watch.stop();
  };
}

/**
 * Starts the one trip recorder: opens trip storage, settles the trip left open by the last run
 * (resumes it or closes it by the lifecycle rules), then follows the adapter session and records
 * every reading until the returned function stops it. It is the only writer of trips and samples,
 * and the only owner of the location watch and its posted-limit lookups, which run only while a
 * trip records. Each reading carries the latest fresh fix and the limit known there. After a trip ends, and at start, it names the start and end
 * places of ended trips in the background. Call it once at app start; nothing happens on import.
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
