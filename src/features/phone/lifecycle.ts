import { AppState } from "react-native";
import { create } from "zustand";
import type { Cancel } from "@/lib/clock";

/**
 * A change in this app's own lifecycle: the driver left it for another app or the home screen,
 * came back to it, or launched it cold into the foreground. Preserved oddity: the phone reports
 * nothing about other apps, so a drive spent in another app with this one never opened records
 * nothing (services/distractionService.ts).
 */
export type AppTransition = "left" | "returned" | "opened";

/**
 * Where lifecycle changes come from. The device implementation wraps React Native's AppState; the
 * development feature plays a fixture's script. `launchedInForeground` answers whether this
 * process started into the foreground; `watch` delivers transitions until stopped.
 */
export type AppLifecycle = {
  launchedInForeground(): boolean;
  watch(onTransition: (transition: AppTransition) => void): Cancel;
};

/** Background and inactive (iOS only) both count as away (distractionService.ts handleAppStateChange). */
function isAway(state: string | null | undefined) {
  return state === "background" || state === "inactive";
}

/**
 * This app's lifecycle through AppState: leaving is active to background or inactive, returning
 * is the reverse, and any other change is neither (distractionService.ts handleAppStateChange).
 * The launch counts as cold into the foreground when AppState reads active as the recorder starts
 * (distractionService.ts detectColdStartWhileDriving). It never reports "opened" from `watch`.
 */
export const deviceLifecycle: AppLifecycle = {
  launchedInForeground: () => AppState.currentState === "active",
  watch(onTransition): Cancel {
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener("change", (next) => {
      const leaving = previous === "active" && isAway(next);
      const returning = isAway(previous) && next === "active";
      previous = next;
      if (leaving) onTransition("left");
      else if (returning) onTransition("returned");
    });
    return () => subscription.remove();
  },
};

/** The one lifecycle store: the source in use. Only this module writes it. */
const useLifecycleStore = create<{ lifecycle: AppLifecycle }>(() => ({
  lifecycle: deviceLifecycle,
}));

/**
 * Replaces this app's lifecycle with another source, such as a replay script, until the next
 * replacement. The development feature calls it before it starts a replay.
 */
export function replaceAppLifecycle(lifecycle: AppLifecycle) {
  useLifecycleStore.setState({ lifecycle });
}

/** Whether the current source says this process launched into the foreground. The recorder asks once, at start. */
export function appLaunchedInForeground() {
  return useLifecycleStore.getState().lifecycle.launchedInForeground();
}

/**
 * Watches lifecycle transitions on the current source until stopped, moving to a replacement
 * source when one arrives. The trip recorder is the only caller, and only while a trip is open.
 */
export function watchAppLifecycle(onTransition: (transition: AppTransition) => void): Cancel {
  let stop = useLifecycleStore.getState().lifecycle.watch(onTransition);
  const unsubscribe = useLifecycleStore.subscribe((store, previous) => {
    if (store.lifecycle === previous.lifecycle) return;
    stop();
    stop = store.lifecycle.watch(onTransition);
  });
  return () => {
    unsubscribe();
    stop();
  };
}

/**
 * Calls `onChange` with whether this app is on screen each time that changes, until stopped:
 * false once it is in the background, true when it is back. Always the phone's own AppState,
 * never a replay script, because it is what the OS goes by: measured on the Android emulator,
 * JS timers stop while the app is in the background, except while a background location task
 * runs. The trip recorder hands its sampling to background location by it.
 */
export function watchAppVisibility(onChange: (visible: boolean) => void): Cancel {
  let visible = appVisible();
  const subscription = AppState.addEventListener("change", (next) => {
    if (visible === (next !== "background")) return;
    visible = next !== "background";
    onChange(visible);
  });
  return () => subscription.remove();
}

/** Whether this app is on screen now: anything but the background, as `watchAppVisibility` counts it. */
export function appVisible() {
  return AppState.currentState !== "background";
}
