import { create } from "zustand";
import {
  type BackgroundDelivery,
  newestDeliveredFix,
  reconcileBackgroundLocation,
} from "@/features/location";
import { systemClock } from "@/lib/clock";
import { decideBackgroundDelivery } from "./backgroundPolicy";
import { openTripStorage, type Stored, type TripStorage } from "./storage";

/*
 * Background recording: the device setting, whether background location updates run, and where
 * a delivery goes. The trip recorder runs the updates and takes deliveries while it runs; a JS
 * context it never started in settles the stored trip by the legacy rules instead.
 */

/** The setting row: "on" while background recording is on; absent is off, the legacy default. */
const enabledKey = "background-recording";
/** The wall-clock time the last background delivery recorded a sample (legacy flux_last_background_update). */
const lastUpdateKey = "background-last-update";

/** Why the location service could not start (see `backgroundStartFailure`). */
type BackgroundFailure = "app-not-on-screen" | "refused";

/**
 * The location service as the recorder last left it. `not-wanted`: the setting is off or no trip
 * is open, so it is deliberately stopped. `failed`: it was wanted and the start failed; `retried`
 * says the automatic retry has been used (see `decideBackgroundService`).
 */
export type BackgroundService =
  | { status: "not-wanted" }
  | { status: "starting" }
  | { status: "running" }
  | { status: "failed"; reason: BackgroundFailure; retried: boolean };

/** What screens read about background recording. */
export type BackgroundRecording = {
  /** The driver's setting. */
  enabled: boolean;
  /** The location service, which runs only while the setting is on and a trip is open. */
  service: BackgroundService;
  /** When a background delivery last recorded a sample, in epoch milliseconds, or null if never. */
  lastUpdate: number | null;
};

/**
 * The one background store. `deliver` is the running recorder's handler for a delivery, null
 * while no recorder runs in this JS context. Only this feature writes it.
 */
const useBackgroundStore = create<
  BackgroundRecording & { deliver: ((delivery: BackgroundDelivery) => Promise<void>) | null }
>(() => ({ enabled: false, service: { status: "not-wanted" }, lastUpdate: null, deliver: null }));

/** Reads background recording in a component, for example `useBackgroundRecording((b) => b.enabled)`. */
export function useBackgroundRecording<T>(select: (background: BackgroundRecording) => T) {
  return useBackgroundStore(select);
}

/** The background store, for the recorder in this feature. */
export const backgroundStore = useBackgroundStore;

/** Reads the setting and the last update from storage into the store. The recorder calls it at start. */
export function loadBackgroundRecording(storage: TripStorage) {
  const enabled = storage.readSetting(enabledKey);
  const stored = storage.readSetting(lastUpdateKey);
  const lastUpdate = stored.ok && stored.value !== null ? Number(stored.value) : Number.NaN;
  useBackgroundStore.setState({
    enabled: enabled.ok && enabled.value === "on",
    lastUpdate: Number.isFinite(lastUpdate) ? lastUpdate : null,
  });
}

/**
 * Stores the setting and puts it in the store, where the running recorder follows it: on, it
 * starts background location while a trip is open; off, it stops it. The settings feature calls
 * it once the platform granted what background recording needs.
 */
export function changeBackgroundRecording(on: boolean): Stored<null> {
  const storage = openTripStorage();
  if (!storage.ok) return storage;
  const stored = on
    ? storage.value.writeSetting(enabledKey, "on")
    : storage.value.removeSetting(enabledKey);
  if (stored.ok) useBackgroundStore.setState({ enabled: on });
  return stored;
}

/** Notes that a background delivery recorded a sample now. */
export function noteBackgroundUpdate(storage: TripStorage) {
  const now = Date.now();
  useBackgroundStore.setState({ lastUpdate: now });
  storage.writeSetting(lastUpdateKey, String(now));
}

/**
 * A delivery in a JS context with no recorder, such as one Android launched headless for the
 * task. Without the adapter session there is no car to read, so it only settles the stored trip
 * (legacy backgroundService.ts prepareSessionForSample): it closes a suspended trip past its grace
 * or a stale one, and stops the updates once no trip is open or the setting is off. A current
 * trip is left as it is; nothing here can add a sample to it.
 */
function settleWithoutRecorder() {
  const opened = openTripStorage();
  if (!opened.ok) return Promise.resolve();
  const storage = opened.value;
  const loaded = storage.loadState();
  const enabled = storage.readSetting(enabledKey);
  if (!loaded.ok || !enabled.ok) return Promise.resolve();
  const on = enabled.value === "on";
  const state = loaded.value;
  const decision = decideBackgroundDelivery({
    enabled: on,
    recorderLive: false,
    state,
    now: systemClock.now(),
  });
  const closed =
    decision.action === "close" &&
    state.status !== "idle" &&
    storage.apply([{ kind: "end", id: state.trip.id, at: decision.at }]).ok;
  const open = state.status !== "idle" && !closed;
  return reconcileBackgroundLocation(on && open).then(() => undefined);
}

/**
 * Handles one delivery of the background location task: the running recorder's step when there
 * is one, else `settleWithoutRecorder`. The returned promise keeps the task, and with it the JS
 * timers the step needs, alive until the step is done. Failures are logged; a delivery never
 * throws into the task.
 */
export async function handleBackgroundDelivery(data: unknown, error: unknown) {
  if (error) {
    console.warn("Background location failed:", error);
    return;
  }
  const delivery = newestDeliveredFix(data);
  if (delivery === null) return;
  const { deliver } = useBackgroundStore.getState();
  try {
    await (deliver ? deliver(delivery) : settleWithoutRecorder());
  } catch (failure) {
    console.warn("Could not record a background delivery:", failure);
  }
}
