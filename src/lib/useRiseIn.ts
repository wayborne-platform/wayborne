import { useEffect, useState } from "react";
import { Animated, Easing } from "react-native";

/** The legacy TIMING_CONFIG (utils/animationConfig.ts): 300 ms on a bezier ease. */
const timing = { duration: 300, easing: Easing.bezier(0.25, 0.1, 0.25, 1), useNativeDriver: true };

/**
 * A bottom sheet's entrance and exit, as the legacy onboarding sheet moved (Onboarding.tsx): on
 * mount the dim fades in over 300 ms while the sheet springs up from 1000 points with the legacy
 * SPRING_CONFIG (damping 15, stiffness 150, mass 1). `leave` fades the dim and slides the sheet
 * back down over 300 ms, then calls `done`. Pass `dim` to the dim's opacity and `offset` to the
 * sheet's `transform: [{ translateY }]`.
 */
export function useRiseIn() {
  const [dim] = useState(() => new Animated.Value(0));
  const [offset] = useState(() => new Animated.Value(1000));
  useEffect(() => {
    const animation = Animated.parallel([
      Animated.timing(dim, { toValue: 1, ...timing }),
      Animated.spring(offset, {
        toValue: 0,
        damping: 15,
        stiffness: 150,
        mass: 1,
        useNativeDriver: true,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [dim, offset]);
  const leave = (done: () => void) =>
    Animated.parallel([
      Animated.timing(dim, { toValue: 0, ...timing }),
      Animated.timing(offset, { toValue: 1000, ...timing }),
    ]).start(done);
  return { dim, offset, leave };
}
