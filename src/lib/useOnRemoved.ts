import { useNavigation } from "expo-router";
import { useEffect } from "react";

/**
 * Runs `leave` once the calling screen has been removed, however it went: a close control
 * calling `router.back()`, Android back, or a gesture. A screen that saves on close passes its
 * save, so every way out saves through one path. `leave` runs after the screen unmounts, so it
 * may only use values it closed over, never set the screen's state.
 */
export function useOnRemoved(leave: () => void) {
  const navigation = useNavigation();
  useEffect(() => {
    const unsubscribe = navigation.addListener("removed", leave);
    // React runs this cleanup before the event fires, so the listener must outlive it by a tick.
    return () => queueMicrotask(unsubscribe);
  }, [navigation, leave]);
}
