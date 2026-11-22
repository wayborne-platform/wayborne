import { DeviceMotion } from "expo-sensors";
import { Platform } from "react-native";
import { create } from "zustand";
import type { Cancel } from "@/lib/clock";

/** One motion reading: the phone's acceleration on its x and y axes, gravity removed, in m/s². */
export type MotionReading = { x: number; y: number };

/**
 * Where motion readings come from. The device source wraps `expo-sensors`; the development
 * feature plays a fixture's motion timeline. `watch` delivers readings until the returned
 * function is called, and delivers none without permission or a sensor.
 */
export type MotionSource = { watch(onReading: (reading: MotionReading) => void): Cancel };

/** The legacy sensor interval (services/loggingService.ts initializeMotionSensor). */
const updateIntervalMs = 100;

/**
 * The phone's own DeviceMotion every 100 ms, as the legacy recorder read it: only a reading that
 * has both acceleration and rotation counts, and a missing axis reads 0
 * (loggingService.ts initializeMotionSensor). On iOS it asks for motion permission when it is
 * undetermined, which happens when the first drive starts. On Android it asks nothing:
 * motion sensors at 10 Hz need no permission, and the ACTIVITY_RECOGNITION permission
 * expo-sensors asks for is blocked in the app config. Failures are logged and deliver nothing.
 */
export const deviceMotion: MotionSource = {
  watch(onReading): Cancel {
    let active = true;
    let subscription: { remove(): void } | null = null;
    void (async () => {
      try {
        if (Platform.OS === "ios") {
          let permission = await DeviceMotion.getPermissionsAsync();
          if (permission.status !== "granted" && permission.canAskAgain)
            permission = await DeviceMotion.requestPermissionsAsync();
          if (permission.status !== "granted") return;
        }
        if (!active) return;
        DeviceMotion.setUpdateInterval(updateIntervalMs);
        const started = DeviceMotion.addListener(({ acceleration, rotation }) => {
          // The legacy listener read a reading only when both were present.
          if (active && acceleration && rotation)
            onReading({ x: acceleration.x || 0, y: acceleration.y || 0 });
        });
        if (active) subscription = started;
        else started.remove();
      } catch (error) {
        console.warn("Could not watch motion:", error);
      }
    })();
    return () => {
      active = false;
      subscription?.remove();
    };
  },
};

/**
 * Whether the phone's motion sensor may be read now. Always on Android, where the sensor at this
 * rate needs no permission; on iOS the Motion & Fitness permission is granted.
 */
export async function readMotionPermission() {
  if (Platform.OS !== "ios") return true;
  return (await DeviceMotion.getPermissionsAsync()).status === "granted";
}

/**
 * Asks iOS for Motion & Fitness now, as car setup's permissions step does, rather than when the
 * first drive starts; resolves whether it is granted. Android has nothing to ask and resolves true.
 */
export async function requestMotionPermission() {
  if (Platform.OS !== "ios") return true;
  return (await DeviceMotion.requestPermissionsAsync()).status === "granted";
}

/** The one motion store: the source in use. Only this module writes it. */
const useMotionStore = create<{ source: MotionSource }>(() => ({ source: deviceMotion }));

/**
 * Replaces the phone's motion sensor with another source, such as a replayed timeline, until the
 * next replacement. The development feature calls it before it starts a replay.
 */
export function replaceMotionSource(source: MotionSource) {
  useMotionStore.setState({ source });
}

/**
 * Watches motion on the current source until stopped, moving to a replacement source when one
 * arrives. The trip recorder is the only caller, and only while a trip records.
 */
export function watchMotion(onReading: (reading: MotionReading) => void): Cancel {
  let stop = useMotionStore.getState().source.watch(onReading);
  const unsubscribe = useMotionStore.subscribe((store, previous) => {
    if (store.source === previous.source) return;
    stop();
    stop = store.source.watch(onReading);
  });
  return () => {
    unsubscribe();
    stop();
  };
}
