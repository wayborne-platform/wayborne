import * as Location from "expo-location";
import { PermissionsAndroid, Platform } from "react-native";
import { z } from "zod";
import { deliveredFix, permissionOf } from "./deviceLocation";
import { backgroundLocationSupported, type DeliveredFix } from "./source";

/**
 * One background delivery's newest fix and when the platform measured it, in epoch milliseconds.
 * A delivery can carry a fix measured well before it arrives: measured on the emulator, the first
 * wake after the app leaves the screen brings, beside the current fix, one taken 30 s earlier.
 */
export type BackgroundDelivery = { fix: DeliveredFix; measuredAt: number };

/*
 * Background location updates: the phone's own location delivered to a task-manager task while
 * the app is not on screen, kept alive on Android by a location foreground service with its
 * notification. The trip recorder decides when they run; this module only starts, stops and
 * reads them. Values and copy are the legacy app's (services/backgroundLocationTaskService.ts).
 */

/** The task the updates are delivered to (legacy LOCATION_TASK_NAME). The drive feature defines it. */
export const backgroundLocationTask = "flux-background-location";

/**
 * The legacy update settings: High accuracy, every 50 m or 30 s (the time only on Android),
 * automotive navigation, never paused, the blue indicator on iOS, and the foreground service's
 * notification on Android. The legacy notification colour (#00202d) is left out: a raw colour in
 * app code breaks the token rule, and Android shows the notification without one.
 */
const updateOptions: Location.LocationTaskOptions = {
  accuracy: Location.Accuracy.High,
  distanceInterval: 50,
  timeInterval: 30_000,
  pausesUpdatesAutomatically: false,
  activityType: Location.ActivityType.AutomotiveNavigation,
  showsBackgroundLocationIndicator: true,
  foregroundService: {
    notificationTitle: "Wayborne is monitoring your drive",
    notificationBody: "Recording vehicle data in the background",
  },
};

/**
 * Starts or stops the updates so they run exactly when `wanted` and the current provider is the
 * device's, and answers whether they run afterwards (legacy reconcileBackgroundLocationTask:
 * start when wanted and not running, stop when running and not wanted). Rejects when the platform
 * refuses, such as without background permission.
 */
export async function reconcileBackgroundLocation(wanted: boolean) {
  const run = wanted && backgroundLocationSupported();
  const running = await Location.hasStartedLocationUpdatesAsync(backgroundLocationTask);
  if (run && !running)
    await Location.startLocationUpdatesAsync(backgroundLocationTask, updateOptions);
  if (!run && running) await Location.stopLocationUpdatesAsync(backgroundLocationTask);
  return run;
}

/**
 * Why starting the updates failed, from what expo-location rejected with: `app-not-on-screen`
 * when Android refused to start the location service because the app was not in front
 * (ERR_FOREGROUND_SERVICE_START_NOT_ALLOWED), as while a system dialog covers it, which passes
 * once the app is back; `refused` for anything else.
 */
export function backgroundStartFailure(error: unknown) {
  return error instanceof Error &&
    "code" in error &&
    error.code === "ERR_FOREGROUND_SERVICE_START_NOT_ALLOWED"
    ? "app-not-on-screen"
    : "refused";
}

/** Background location permission as the system reports it now. */
export async function readBackgroundLocationPermission() {
  return permissionOf(await Location.getBackgroundPermissionsAsync());
}

/**
 * Asks for background location: "Always" on iOS; on Android 11 and later the system opens this
 * app's location page in phone Settings, where the driver picks "Allow all the time".
 */
export async function requestBackgroundLocationPermission() {
  return permissionOf(await Location.requestBackgroundPermissionsAsync());
}

/**
 * Asks Android 13 and later to allow notifications, so the foreground service's notification
 * shows. True when allowed, and always on iOS and older Android, which have nothing to ask here.
 */
export async function requestServiceNotificationPermission() {
  if (Platform.OS !== "android" || Platform.Version < 33) return true;
  const answer = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
  );
  return answer === PermissionsAndroid.RESULTS.GRANTED;
}

/** What expo-location hands the task: the fixes since the last delivery, oldest first. */
const delivery = z.object({
  locations: z.array(
    z.object({
      coords: z.object({
        latitude: z.number(),
        longitude: z.number(),
        speed: z.number().nullish(),
        accuracy: z.number().nullish(),
        heading: z.number().nullish(),
      }),
      timestamp: z.number(),
    }),
  ),
});

/**
 * The newest fix of one task delivery with its measuring time, or null when it carries none that
 * is a position. The task's
 * data is untyped, so it is parsed here once (legacy backgroundService.ts takes `locations.at(-1)`).
 */
export function newestDeliveredFix(data: unknown): BackgroundDelivery | null {
  const parsed = delivery.safeParse(data);
  const newest = parsed.success ? parsed.data.locations.at(-1) : undefined;
  const fix = newest === undefined ? null : deliveredFix(newest.coords);
  return newest === undefined || fix === null ? null : { fix, measuredAt: newest.timestamp };
}
