import { AppState, Linking } from "react-native";
import { create } from "zustand";
import type { Cancel, Clock, ClockTime } from "@/lib/clock";
import { deviceLocation } from "./deviceLocation";
import type { Metres, MetresPerSecond, Position } from "./geo";
import {
  followSpeedLimits,
  type LimitFollower,
  type PostedLimit,
  type SpeedLimits,
  unknownLimit,
} from "./speedLimit";

/** One position report. `at` is on the clock the watcher passed, never the platform's own time. */
export type Fix = {
  position: Position;
  /** Speed over ground, or null when the platform gave none. */
  gpsSpeed: MetresPerSecond | null;
  /** Radius of uncertainty, or null when the platform gave none. */
  accuracy: Metres | null;
  /** Direction of travel in degrees from north, or null when the platform gave none. */
  heading: number | null;
  at: ClockTime;
};

/** A fix as the platform delivered it, before the receiver stamps it on its clock. */
export type DeliveredFix = Omit<Fix, "at">;

/**
 * Foreground location permission as the system reports it. `denied` with `canAskAgain` false is
 * a refusal only phone Settings can lift.
 */
export type LocationPermission =
  | { status: "granted" }
  | { status: "undetermined" }
  | { status: "denied"; canAskAgain: boolean };

/**
 * Where fixes come from. The device implementation wraps `expo-location`; the development feature
 * plays a fixture's route. `watch` delivers fixes stamped on `clock` until the returned function
 * is called, and delivers none without permission. With `mayAskForAccuracy`, the device's watch may
 * show Google Play services' prompt to turn on Location Accuracy when that setting is off;
 * without it, it never does. `supportsBackground` is whether background
 * location updates are this source's fixes: true only for the device, since a replayed route
 * runs on JS timers, which stop in the background.
 */
type LocationSource = {
  supportsBackground: boolean;
  readPermission(): Promise<LocationPermission>;
  requestPermission(): Promise<LocationPermission>;
  watch(clock: Clock, onFix: (fix: Fix) => void, mayAskForAccuracy: boolean): Cancel;
};

/**
 * Reverse geocoding to the name a trip title uses. Resolves null when nothing can name the
 * position, and rejects on a failure worth retrying later (no network, rate limit).
 */
type PlaceNames = { nameOf(position: Position): Promise<string | null> };

/** A location source and the geocoder and posted limits that go with it. */
export type LocationProvider = {
  source: LocationSource;
  placeNames: PlaceNames;
  speedLimits: SpeedLimits;
};

/**
 * The one location store: the provider in use, its permission (null until first read), and the
 * posted limit at the latest fix while a watch runs. Only this module writes it.
 */
const useLocationStore = create<{
  provider: LocationProvider;
  permission: LocationPermission | null;
  limit: PostedLimit;
}>(() => ({ provider: deviceLocation, permission: null, limit: unknownLimit }));

/** Reads the location permission in a component. Null until it has been read once. */
export function useLocationPermission() {
  return useLocationStore((store) => store.permission);
}

/**
 * Reads the posted limit where the phone is now in a component: the newest lookup's answer while
 * the latest fix is within 60 m of where it was asked, else unknown. Unknown while no drive records.
 */
export function useSpeedLimit() {
  return useLocationStore((store) => store.limit);
}

/** Reads the provider's permission into the store, unless the provider changed meanwhile. */
async function refreshPermission() {
  const { provider } = useLocationStore.getState();
  try {
    const permission = await provider.source.readPermission();
    if (useLocationStore.getState().provider === provider)
      useLocationStore.setState({ permission });
  } catch (error) {
    console.warn("Could not read the location permission:", error);
  }
}

/**
 * Keeps the permission in the store current: reads it now and each time the app returns to the
 * foreground, where a change made in phone Settings shows up. The root layout runs it for the
 * app's life.
 */
export function watchLocationPermission(): Cancel {
  void refreshPermission();
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") void refreshPermission();
  });
  return () => subscription.remove();
}

/** Shows the system's foreground permission request and stores the answer. Rejects when the request fails. */
export async function requestLocationPermission() {
  const { provider } = useLocationStore.getState();
  const permission = await provider.source.requestPermission();
  if (useLocationStore.getState().provider === provider) useLocationStore.setState({ permission });
  return permission;
}

/** Opens this app's page in phone Settings, where a refused permission can be allowed. */
export function openLocationSettings() {
  return Linking.openSettings();
}

/**
 * Replaces the device's location with another provider, such as a replayed route, until the
 * next replacement. The development feature calls it before it starts a replay.
 */
export function replaceLocationProvider(provider: LocationProvider) {
  useLocationStore.setState({ provider, permission: null });
  void refreshPermission();
}

/** Whether two limits read the same. */
function sameLimit(first: PostedLimit, second: PostedLimit) {
  return first.kind === "known"
    ? second.kind === "known" && first.mph === second.mph
    : second.kind === "unknown";
}

/**
 * Watches location on the current provider, stamping fixes on `clock`, and looks up the posted
 * limit at the latest fix every 5 s of `clock` (see `followSpeedLimits`), until stopped. When
 * permission turns granted while it runs, the watch starts again, so a driver who allows location
 * mid-drive gets fixes from then on. It keeps the store's limit at the latest fix for Live, and
 * clears it when stopped. `mayAskForAccuracy` is whether it may show the Location Accuracy prompt
 * (see `LocationSource`). The trip recorder is the only caller, and only while a trip records.
 */
export function watchLocation(
  clock: Clock,
  onFix: (fix: Fix) => void,
  mayAskForAccuracy: boolean,
): LimitFollower {
  const { provider } = useLocationStore.getState();
  let latestFix: Fix | null = null;
  let limits: LimitFollower | null = null;
  const publish = () => {
    const limit = limits?.limitAt(latestFix?.position ?? null) ?? unknownLimit;
    if (!sameLimit(limit, useLocationStore.getState().limit)) useLocationStore.setState({ limit });
  };
  const deliver = (fix: Fix) => {
    latestFix = fix;
    publish();
    onFix(fix);
  };
  // The watch first, so a fix it delivers at once is there for the first lookup.
  let stopWatch = provider.source.watch(clock, deliver, mayAskForAccuracy);
  const follower = followSpeedLimits(clock, provider.speedLimits, () => latestFix, publish);
  limits = follower;
  const unsubscribe = useLocationStore.subscribe((store, previous) => {
    if (store.permission?.status === "granted" && previous.permission?.status !== "granted") {
      stopWatch();
      stopWatch = provider.source.watch(clock, deliver, mayAskForAccuracy);
    }
  });
  return {
    limitAt: follower.limitAt,
    stop() {
      unsubscribe();
      stopWatch();
      follower.stop();
      useLocationStore.setState({ limit: unknownLimit });
    },
  };
}

/**
 * How long a background delivery waits for the posted limit before recording without one
 * (utils/backgroundLocationDelivery.ts BACKGROUND_SPEED_LIMIT_TIMEOUT_MS).
 */
const backgroundLimitTimeoutMs = 2_500;

/**
 * The posted limit at one fix, from one lookup on the current provider, or unknown when it does
 * not answer within 2.5 s of `clock`. The trip recorder asks it once per background delivery,
 * where the 5 s follower of `watchLocation` does not run (backgroundService.ts
 * readPostedSpeedLimit). Never rejects.
 */
export function lookUpLimit(clock: Clock, fix: Fix): Promise<PostedLimit> {
  const { provider } = useLocationStore.getState();
  return new Promise((resolve) => {
    const cancel = clock.after(backgroundLimitTimeoutMs, () => resolve(unknownLimit));
    void provider.speedLimits.limitAt(fix).then((limit) => {
      cancel();
      resolve(limit);
    });
  });
}

/** Whether the current provider's fixes can come from background location updates. */
export function backgroundLocationSupported() {
  return useLocationStore.getState().provider.source.supportsBackground;
}

/** The current provider's name for a position. The trip recorder titles trips with it. */
export function placeNameOf(position: Position) {
  return useLocationStore.getState().provider.placeNames.nameOf(position);
}
