import { useEffect, useState } from "react";

/**
 * Runs `load` once the calling component mounts and returns what it resolves to, or undefined
 * until then and after a rejection. Only the first render's `load` runs; a result that arrives
 * after unmount is dropped. The trip map snaps its route with it.
 */
export function useResolved<T>(load: () => Promise<T>): T | undefined {
  const [first] = useState(() => load);
  const [value, setValue] = useState<{ resolved: T }>();
  useEffect(() => {
    let mounted = true;
    first().then(
      (resolved) => {
        if (mounted) setValue({ resolved });
      },
      (error: unknown) => console.warn("A load for this screen failed:", error),
    );
    return () => {
      mounted = false;
    };
  }, [first]);
  return value?.resolved;
}
