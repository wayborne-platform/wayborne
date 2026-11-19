import { Animated, Text, View } from "react-native";
import { useBannerSlide } from "@/lib/useBannerSlide";

/**
 * The app's one toast (legacy AlertBanner): a green pill with white text that slides down from
 * the top, stays 2 s and slides away. It never takes a touch. Screen readers hear it as a live
 * region. Mount it with a new `key` to show it again.
 */
export function Banner({ testID, message }: { testID: string; message: string }) {
  const translateY = useBannerSlide(100, 2_000);
  return (
    <Animated.View
      pointerEvents="none"
      style={{ transform: [{ translateY }] }}
      className="absolute inset-x-0 top-0 items-center pt-15"
    >
      <View
        testID={testID}
        accessible
        accessibilityLiveRegion="polite"
        accessibilityLabel={message}
        className="rounded-panel bg-success px-5 py-2.5 shadow-dialog"
      >
        <Text className="text-row font-semibold text-primary-on">{message}</Text>
      </View>
    </Animated.View>
  );
}
