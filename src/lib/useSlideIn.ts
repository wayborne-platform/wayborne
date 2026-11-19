import { useEffect, useState } from "react";
import { Animated, Easing } from "react-native";

/**
 * A vertical offset that starts `distance` points down when the caller mounts and eases to 0 over
 * 300 ms with the legacy TIMING_CONFIG curve (bezier 0.25, 0.1, 0.25, 1; utils/animationConfig.ts).
 * Pass it to a view's `transform: [{ translateY }]`. The Settings card slides up with it.
 */
export function useSlideIn(distance: number) {
  const [offset] = useState(() => new Animated.Value(distance));
  useEffect(() => {
    const animation = Animated.timing(offset, {
      toValue: 0,
      duration: 300,
      easing: Easing.bezier(0.25, 0.1, 0.25, 1),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [offset]);
  return offset;
}
