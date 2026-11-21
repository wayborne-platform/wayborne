import { changeBackgroundRecording } from "@/features/drive";
import {
  requestBackgroundLocationPermission,
  requestLocationPermission,
  requestServiceNotificationPermission,
} from "@/features/location";

/** What turning background recording on or off came to, with the reason when it did not. */
export type BackgroundChange = { ok: true } | { ok: false; message: string };

/** The message of anything thrown. */
function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Turns background recording on, asking for what the platform needs first, in the legacy order
 * and with its reasons (services/backgroundService.ts startBackgroundMonitoring): location while
 * in use, then background location ("Always" on iOS; on Android the system sends the driver to
 * the app's location page in phone Settings to pick "Allow all the time"), then on Android 13 and
 * later notifications, for the location service's notification. A refused location leaves the
 * setting off with the reason; refused notifications do not, as in the legacy app, since the
 * service runs without its notification showing.
 */
export async function turnOnBackgroundRecording(): Promise<BackgroundChange> {
  try {
    if ((await requestLocationPermission()).status !== "granted")
      return { ok: false, message: "Location permission is required for background monitoring." };
    if ((await requestBackgroundLocationPermission()).status !== "granted")
      return {
        ok: false,
        message:
          'Set location access to "Always" in Settings to keep logging trips while Wayborne is closed.',
      };
    await requestServiceNotificationPermission().catch((error: unknown) =>
      console.warn("Could not ask for notification permission:", error),
    );
  } catch (error) {
    return { ok: false, message: messageOf(error) };
  }
  const stored = changeBackgroundRecording(true);
  return stored.ok ? { ok: true } : { ok: false, message: stored.message };
}

/**
 * Turns background recording off. Background location stops at once; a trip that is open keeps
 * recording while the app is on screen.
 */
export function turnOffBackgroundRecording(): BackgroundChange {
  const stored = changeBackgroundRecording(false);
  return stored.ok ? { ok: true } : { ok: false, message: stored.message };
}
