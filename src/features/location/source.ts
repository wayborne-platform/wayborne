import { AppState, Linking } from "react-native";
import { create } from "zustand";
import type { Cancel, Clock, ClockTime } from "@/lib/clock";
import { deviceLocation } from "./deviceLocation";
import type { Metres, MetresPerSecond, Position } from "./geo";

/** One position report. `at` is on the clock the watcher passed, never the platform's own time. */
export type Fix = {
  position: Position;
  /** Speed over ground, or null when the platform gave none. */
  gpsSpeed: MetresPerSecond | null;
  /** Radius of uncertainty, or null when the platform gave none. */
  accuracy: Metres | null;
  at: ClockTime;
};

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
 * is called, and delivers none without permission.
 */
type LocationSource = {
  readPermission(): Promise<LocationPermission>;
  requestPermission(): Promise<LocationPermission>;
  watch(clock: Clock, onFix: (fix: Fix) => void): Cancel;
};

/**
 * Reverse geocoding to the name a trip title uses. Resolves null when nothing can name the
 * position, and rejects on a failure worth retrying later (no network, rate limit).
 */
type PlaceNames = { nameOf(position: Position): Promise<string | null> };

/** A location source and the geocoder that goes with it. */
export type LocationProvider = { source: LocationSource; placeNames: PlaceNames };

/**
 * The one location store: the provider in use and its permission, null until first read. Only
 * this module writes it.
 */
const useLocationStore = create<{
  provider: LocationProvider;
  permission: LocationPermission | null;
}>(() => ({ provider: deviceLocation, permission: null }));

/** Reads the location permission in a component. Null until it has been read once. */
export function useLocationPermission() {
  return useLocationStore((store) => store.permission);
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

/**
 * Watches location on the current provider, stamping fixes on `clock`, until the returned
 * function is called. When permission turns granted while it runs, the watch starts again, so a
 * driver who allows location mid-drive gets fixes from then on. The trip recorder is the only
 * caller, and only while a trip records.
 */
export function watchLocation(clock: Clock, onFix: (fix: Fix) => void): Cancel {
  const { provider } = useLocationStore.getState();
  let stopWatch = provider.source.watch(clock, onFix);
  const unsubscribe = useLocationStore.subscribe((store, previous) => {
    if (store.permission?.status === "granted" && previous.permission?.status !== "granted") {
      stopWatch();
      stopWatch = provider.source.watch(clock, onFix);
    }
  });
  return () => {
    unsubscribe();
    stopWatch();
  };
}

/** The current provider's name for a position. The trip recorder titles trips with it. */
export function placeNameOf(position: Position) {
  return useLocationStore.getState().provider.placeNames.nameOf(position);
}
