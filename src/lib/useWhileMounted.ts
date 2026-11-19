import { useEffect } from "react";

/**
 * Runs `start` once the calling component mounts and the stop it returns when it unmounts.
 * The root layouts start app-wide services with it, such as `useWhileMounted(startTripRecorder)`.
 * Pass a module-level function, so it never changes between renders.
 */
export function useWhileMounted(start: () => () => void) {
  useEffect(start, [start]);
}
