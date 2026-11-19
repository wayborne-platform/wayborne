import { useEffect, useState } from "react";
import { Animated } from "react-native";

/**
 * A vertical offset for a banner: it starts `distance` points above where it rests, springs down
 * when the caller mounts, holds for `holdMs`, and springs back up, with the legacy SPRING_CONFIG
 * (damping 15, stiffness 150, mass 1; components/AlertBanner.tsx). Mount a new caller, for example
 * with a new `key`, to show the banner again. Pass it to `transform: [{ translateY }]`.
 */
export function useBannerSlide(distance: number, holdMs: number) {
  const [offset] = useState(() => new Animated.Value(-distance));
  useEffect(() => {
    const spring = (toValue: number) =>
      Animated.spring(offset, {
        toValue,
        damping: 15,
        stiffness: 150,
        mass: 1,
        useNativeDriver: true,
      });
    const animation = Animated.sequence([spring(0), Animated.delay(holdMs), spring(-distance)]);
    animation.start();
    return () => animation.stop();
  }, [offset, distance, holdMs]);
  return offset;
}
