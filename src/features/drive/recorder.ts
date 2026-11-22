import { create } from "zustand";
import {
  type AdapterState,
  type Reading,
  readAdapterOnce,
  speedInMph,
  watchAdapter,
} from "@/features/adapter";
import {
  type BackgroundDelivery,
  backgroundStartFailure,
  type Fix,
  lookUpLimit,
  type PostedLimit,
  type Position,
  readBackgroundLocationPermission,
  reconcileBackgroundLocation,
  unknownLimit,
  watchLocation,
} from "@/features/location";
import {
  type AppTransition,
  appLaunchedInForeground,
  appVisible,
  watchAppLifecycle,
  watchAppVisibility,
  watchMotion,
} from "@/features/phone";
import {
  type HabitTrend,
  habitTrend,
  habitTripLimit,
  type RollingScore,
  rollingScore,
  rollingWindowStart,
  type TurningForce,
  toTurningForce,
} from "@/features/score";
import { type Cancel, type Clock, type ClockTime, systemClock } from "@/lib/clock";
import {
  backgroundStore,
  changeBackgroundRecording,
  loadBackgroundRecording,
  noteBackgroundUpdate,
} from "./background";
import {
  decideBackgroundDelivery,
  decideBackgroundService,
  type ServiceCause,
} from "./backgroundPolicy";
import {
  type Decision,
  type DriveEvent,
  decide,
  nextCheckAt,
  openTripIsCurrent,
  restore,
  type TripEvent,
  type TripState,
} from "./lifecycle";
import {
  freshPhoneState,
  onReading,
  onTransition,
  type PhoneState,
  rebasePhoneState,
} from "./phoneHandling";
import { resolvePendingPlaces } from "./places";
import { openTripStorage, type TripSummary } from "./storage";
import { checkTurning } from "./turning";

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

/**
 * The trip state as the recorder last committed it, with the trip list read in the same commit and
 * the clock its times are on. Null until the recorder has settled the trip storage left open.
 */
export type TripSnapshot = { state: TripState; list: TripList; clock: Clock };

/** The committed trip state and its clock. Only the recorder writes it, at the end of each commit. */
const useTripStateStore = create<{ committed: { state: TripState; clock: Clock } | null }>(() => ({
  committed: null,
}));

/**
 * Calls `onChange` with the trip state after every commit of the recorder (each reading, drop,
 * resume, end, turn or phone event), and once at once when the recorder has already settled
 * storage, until stopped. The list in the snapshot is the one that commit left, so a trip that
 * just ended already carries its stored score. The Live Activity follows the trip through it.
 */
export function watchTripState(onChange: (snapshot: TripSnapshot) => void): Cancel {
  const emit = () => {
    const { committed } = useTripStateStore.getState();
    if (committed) onChange({ ...committed, list: useTripListStore.getState().list });
  };
  emit();
  return useTripStateStore.subscribe(emit);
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
 * The oldest a background delivery's fix may be when it is handled. A fresh delivery arrives
 * within about a second of its fix; one Android held back arrives a whole 30 s interval late.
 */
const heldFixMs = 10_000;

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
 * The lifecycle event an adapter state is, if any, with the reading paired with `fix`, the
 * posted limit `limitAt` gives at that position, and the newest motion reading's `turning` force.
 */
function eventFor(
  adapter: AdapterState,
  fix: Fix | null,
  limitAt: (position: Position | null) => PostedLimit,
  turning: TurningForce | null,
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
        fixAt: position === null || fix === null ? null : fix.at,
        speedLimit: limit.kind === "known" ? limit.mph : null,
        turning,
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

/**
 * One run of the recorder over open storage, or a failed list when storage did not open.
 * `launchedInForeground` is whether this run starts a process launched cold into the foreground.
 */
function run(restart: () => void, launchedInForeground: boolean): Cancel {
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
  /**
   * Whether a location watch for the open trip has started in this run, so the next one may not
   * show the Location Accuracy prompt: it shows at most once per trip in each run of the app.
   */
  let accuracyAsked = false;
  /** The running motion watch and the clock it stamps on, while a trip records. */
  let motion: { stop: Cancel; clock: Clock } | null = null;
  /** The newest motion reading's turning force during this recording, and whether it is in a turn. */
  let latestTurning: TurningForce | null = null;
  let inTurn = false;
  /** The running lifecycle watch, while a trip is open. */
  let stopLifecycle: Cancel | null = null;
  /** The phone-handling detector's memory of the open trip. */
  let phone: PhoneState = freshPhoneState;
  /** Whether the open trip took a reading in this run (the legacy live recorder). */
  let live = false;
  /** Whether a place pass runs, and whether another was asked for meanwhile. */
  let naming: "idle" | "running" | "again" = "idle";
  /** Whether the app is in the background, where JS timers stop and nothing polls the car. */
  let away = !appVisible();
  /** The background delivery step running now, which the next one waits for. */
  let delivering: Promise<unknown> = Promise.resolve();
  /** The limit looked up for the last background delivery's fix, which only that fix's reading uses. */
  let deliveredLimit: { position: Position; limit: PostedLimit } | null = null;
  /** Background location starting or stopping, so changes apply in order. */
  let reconciling: Promise<unknown> = Promise.resolve();

  loadBackgroundRecording(storage);

  /** Whether background location carries the trip now: the setting is on and the updates run. */
  const backgroundDriven = () => {
    const { enabled, service } = backgroundStore.getState();
    return enabled && service.status === "running";
  };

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
   * Watches location, and with it the posted limits, while a trip records, on the current clock,
   * and forgets the last fix when it stops, so a fix never outlives the drive it came from. While
   * background location carries the trip with the app away, the watch stops and each delivery
   * brings the fix instead, so the two never both feed the trip. Only the trip's first watch may
   * show the Location Accuracy prompt (see `accuracyAsked`): measured on the emulator, asking on
   * every start brought it back on each return to the screen, 26 times in 45 s.
   */
  const followLocation = () => {
    const wanted = state.status === "recording" && !(away && backgroundDriven());
    if (location && (!wanted || location.clock !== clock)) {
      location.watch.stop();
      location = null;
      latestFix = null;
    }
    if (wanted && !location) {
      location = {
        watch: watchLocation(
          clock,
          (fix) => {
            latestFix = fix;
          },
          !accuracyAsked,
        ),
        clock,
      };
      accuracyAsked = true;
    }
  };

  /** Writes turns or phone events to the open trip. */
  const recordEvents = (events: readonly DriveEvent[]) => {
    if (events.length === 0 || state.status === "idle") return;
    const { id } = state.trip;
    commit(() => ({ state, writes: events.map((event) => ({ kind: "event", id, event })) }));
  };

  /**
   * Watches motion exactly while a trip records, on the current clock. Each reading becomes the
   * motion snapshot of the next sample and goes through the 10 Hz turning check. Starting again
   * forgets the snapshot and any turn in progress.
   */
  const followMotion = () => {
    const wanted = state.status === "recording";
    if (motion && (!wanted || motion.clock !== clock)) {
      motion.stop();
      motion = null;
      latestTurning = null;
      inTurn = false;
    }
    if (wanted && !motion) {
      const motionClock = clock;
      motion = {
        clock: motionClock,
        stop: watchMotion(({ x, y }) => {
          const force = toTurningForce(x, y);
          latestTurning = force;
          if (state.status !== "recording") return;
          const step = checkTurning(inTurn, force, motionClock.now());
          inTurn = step.inTurn;
          if (step.turn) recordEvents([step.turn]);
        }),
      };
    }
  };

  /** A lifecycle transition now, through the phone-handling detector. */
  const onAppTransition = (transition: AppTransition) => {
    const at = clock.now();
    const step = onTransition(phone, transition, at, {
      underway: state.status !== "idle" && (live || openTripIsCurrent(state.trip, at)),
      writable: state.status === "recording",
    });
    phone = step.state;
    recordEvents(step.events);
  };

  /**
   * Runs background location exactly while the setting is on and a trip is open (legacy
   * backgroundLocationLifecycle.ts shouldRunBackgroundLocationTask), one change at a time, as
   * `decideBackgroundService` says for this `cause`, and records the outcome in the store. With
   * the setting on but background permission withdrawn in phone Settings, it turns the setting
   * off instead, as the legacy app did at launch (backgroundService.ts initializeBackgroundService).
   * Android starts the location service only while the app is in front, so a start while a system
   * dialog covers it fails as `app-not-on-screen` and is retried once when the app is back.
   */
  const followBackground = (cause: ServiceCause) => {
    reconciling = reconciling.then(async () => {
      let wanted = backgroundStore.getState().enabled && state.status !== "idle" && !stopped;
      try {
        if (wanted && (await readBackgroundLocationPermission()).status !== "granted") {
          changeBackgroundRecording(false);
          wanted = false;
        }
      } catch (error) {
        console.warn("Could not read background location permission:", error);
      }
      const action = decideBackgroundService(backgroundStore.getState().service, wanted, cause);
      if (action === "keep" || stopped) return;
      if (action === "start") backgroundStore.setState({ service: { status: "starting" } });
      try {
        const running = await reconcileBackgroundLocation(action === "start");
        if (!stopped)
          backgroundStore.setState({
            service: running ? { status: "running" } : { status: "not-wanted" },
          });
      } catch (error) {
        console.warn("Could not change background location:", error);
        if (!stopped)
          backgroundStore.setState({
            service: {
              status: "failed",
              reason: backgroundStartFailure(error),
              retried: cause === "returned",
            },
          });
      }
    });
  };

  /** Watches this app's lifecycle exactly while a trip is open. */
  const followLifecycle = () => {
    const wanted = state.status !== "idle";
    if (stopLifecycle && !wanted) {
      stopLifecycle();
      stopLifecycle = null;
    }
    if (wanted && !stopLifecycle) stopLifecycle = watchAppLifecycle(onAppTransition);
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
    const wasOpen = state.status !== "idle";
    state = decision.state;
    if (decision.writes.some(({ kind }) => kind === "end")) {
      phone = freshPhoneState;
      live = false;
      accuracyAsked = false;
    }
    armCheck();
    followLocation();
    followMotion();
    followLifecycle();
    if (wasOpen !== (state.status !== "idle")) followBackground("changed");
    if (listKey(state) !== shown) refresh();
    if (decision.writes.some(({ kind }) => kind === "end")) nameTrips();
    useTripStateStore.setState({ committed: { state, clock } });
  }

  const unwatch = watchAdapter((adapter, adapterClock) => {
    const clockChanged = adapterClock !== clock;
    if (clockChanged) phone = rebasePhoneState(phone, adapterClock.now() - clock.now());
    clock = adapterClock;
    if (!restored) {
      restored = true;
      commit(() => restore(state, clock.now()));
      followBackground("changed");
      refresh();
      nameTrips();
      // A cold launch into the foreground while a trip is open is the driver opening the app.
      if (launchedInForeground && state.status !== "idle") onAppTransition("opened");
    } else if (clockChanged) {
      armCheck();
      followLocation();
      followMotion();
    }
    const event = eventFor(
      adapter,
      latestFix,
      (position) =>
        location?.watch.limitAt(position) ??
        (deliveredLimit !== null && position === deliveredLimit.position
          ? deliveredLimit.limit
          : unknownLimit),
      latestTurning,
    );
    if (!event) return;
    commit(() => decide(state, event, storage.mintTripId));
    if (event.type !== "reading" || state.status !== "recording") return;
    live = true;
    const step = onReading(phone, {
      mph: speedInMph(event.reading.speed),
      at: event.reading.receivedAt,
      fix: latestFix && { position: latestFix.position, at: latestFix.at },
    });
    phone = step.state;
    recordEvents(step.events);
  });

  /**
   * The app left the screen or came back. Leaving while a trip records without background location
   * carrying it is the adapter going away for the trip, since nothing can poll the car until the
   * app returns: the trip suspends at its last reading and the grace and stale rules decide what
   * happens on return. Either way the location watch follows (see `followLocation`).
   */
  const unwatchVisibility = watchAppVisibility((visible) => {
    away = !visible;
    if (away && state.status === "recording" && !backgroundDriven())
      commit(() => decide(state, { type: "adapter-gone" }, storage.mintTripId));
    if (!away) deliveredLimit = null;
    if (!away) followBackground("returned");
    followLocation();
  });

  /** The setting changed: start or stop background location, and with it hand the watch over. */
  const unwatchSetting = backgroundStore.subscribe((now, before) => {
    if (now.enabled !== before.enabled) followBackground("changed");
    if (
      now.enabled !== before.enabled ||
      (now.service.status === "running") !== (before.service.status === "running")
    )
      followLocation();
  });

  /**
   * One background location delivery while this recorder runs, as one unit of work (legacy
   * backgroundService.ts and utils/backgroundLocationDelivery.ts): the lifecycle check that is
   * due, then for a recording trip the delivered fix, the posted limit there, and one read of the
   * car through the adapter session, which the adapter watch records as one sample. On screen the
   * location watch and the session's poll own the trip, so a delivery there does nothing. A fix
   * measured over 10 s before it is handled records nothing either: the car is read now, and a
   * reading must not be paired with a place the car has left. Measured on the emulator, the first
   * wake after the app leaves brings the fix Android held back from 30 s before with the current
   * one. Deliveries run one at a time, in order.
   */
  const step = async ({ fix: delivered, measuredAt }: BackgroundDelivery) => {
    const decision = decideBackgroundDelivery({
      enabled: backgroundStore.getState().enabled,
      recorderLive: true,
      state,
      now: clock.now(),
    });
    if (decision.action !== "append" || !away || Date.now() - measuredAt > heldFixMs || stopped)
      return;
    commit(() => decide(state, { type: "check", now: clock.now() }, storage.mintTripId));
    if (state.status !== "recording") return;
    const fix: Fix = { ...delivered, at: clock.now() };
    latestFix = fix;
    deliveredLimit = { position: fix.position, limit: await lookUpLimit(clock, fix) };
    if (!stopped && away && (await readAdapterOnce())) noteBackgroundUpdate(storage);
  };
  const deliver = (delivery: BackgroundDelivery) => {
    const next = delivering.then(() => step(delivery));
    delivering = next.catch(() => undefined);
    return next;
  };
  backgroundStore.setState({ deliver });

  return () => {
    stopped = true;
    useTripStateStore.setState({ committed: null });
    unwatch();
    unwatchVisibility();
    unwatchSetting();
    if (backgroundStore.getState().deliver === deliver) backgroundStore.setState({ deliver: null });
    cancelCheck();
    location?.watch.stop();
    motion?.stop();
    stopLifecycle?.();
  };
}

/**
 * Starts the one trip recorder: opens trip storage, settles the trip left open by the last run
 * (resumes it or closes it by the lifecycle rules), then follows the adapter session and records
 * every reading until the returned function stops it. It is the only writer of trips, samples and
 * trip events, and the only owner of the location watch and its posted-limit lookups and of the
 * motion watch, which run only while a trip records, and of the lifecycle watch, which runs while
 * a trip is open, and of background location, which runs while background recording is on and a
 * trip is open. With the app away, background location deliveries take over from the location
 * watch and the session's poll, one read each; without it, leaving the app suspends a recording
 * trip. Each reading carries the latest fresh fix, the limit known there and the newest
 * motion reading's turning force; motion readings raise unsafe-turning records and lifecycle
 * transitions raise phone-handling events by the legacy rules, as does a cold launch into the
 * foreground while a trip is open. After a trip ends, and at start, it names the start and end
 * places of ended trips in the background. After each commit it publishes the trip state for
 * `watchTripState`. Call it once at app start; nothing happens on import.
 */
export function startTripRecorder(): Cancel {
  let stop: Cancel = () => {};
  // Only the first run starts with the launch; a retry after a storage failure does not.
  let launched = appLaunchedInForeground();
  const start = () => {
    stop();
    stop = run(start, launched);
    launched = false;
  };
  start();
  return () => stop();
}
