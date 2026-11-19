import { useEffect, useState } from "react";
import { Animated } from "react-native";

/**
 * Springs from 0 to `target` when the caller mounts, and on to each new target, with the legacy
 * SPRING_CONFIG (damping 15, stiffness 150, mass 1; utils/animationConfig.ts). Returns the
 * animated value, for driving a style or SVG prop, and its rounded reading, for counting a
 * number up. The score dial uses it for its sweep and count-up.
 */
export function useSpring(target: number) {
  const [value] = useState(() => new Animated.Value(0));
  const [rounded, setRounded] = useState(0);
  useEffect(() => {
    const listener = value.addListener((frame) => setRounded(Math.round(frame.value)));
    const animation = Animated.spring(value, {
      toValue: target,
      damping: 15,
      stiffness: 150,
      mass: 1,
      useNativeDriver: false,
    });
    animation.start();
    return () => {
      animation.stop();
      value.removeListener(listener);
    };
  }, [target, value]);
  return { value, rounded };
}
