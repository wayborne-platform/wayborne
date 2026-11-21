import { useEffect, useEffectEvent, useRef } from "react";

/**
 * Runs `onChange` after a render in which `value` differs from the last render's, never on the
 * first. The iOS trip map refits its camera with it when a snapped route replaces the recorded one.
 */
export function useOnChange(value: string, onChange: () => void) {
  const last = useRef(value);
  const run = useEffectEvent(onChange);
  useEffect(() => {
    if (last.current === value) return;
    last.current = value;
    run();
  }, [value]);
}
