import { Text, View } from "react-native";
import { Icon } from "@/ui/Icon";
import { Screen, ScreenTitle } from "@/ui/Screen";
import { SectionHeading } from "@/ui/SectionHeading";

const setupSteps = ["Plug the WiCAN into the OBD-II port.", "Turn the ignition on."] as const;

/**
 * The Live tab with no adapter: the Disconnected panel and the steps to get set up.
 * Rendered by the `app/live.tsx` route.
 */
export function LiveScreen() {
  return (
    <Screen testID="live-screen">
      <View className="mb-4 pt-2">
        <ScreenTitle testID="live-title">Live</ScreenTitle>
      </View>
      <View
        testID="live-connection"
        accessible
        accessibilityLabel="Disconnected. Pair a WiCAN adapter to start live data and trip logging."
        className="w-full flex-row items-start gap-3.5 rounded-panel-lg bg-card p-panel shadow-raised"
      >
        <View className="size-11 items-center justify-center rounded-full bg-card shadow-raised">
          <Icon name="bluetooth-off" className="text-icon-md text-text-secondary" />
        </View>
        <View className="min-w-0 flex-1">
          <Text
            testID="live-connection-title"
            className="mb-0.5 text-headline font-semibold text-text"
          >
            Disconnected
          </Text>
          <Text className="text-body text-text-secondary">
            Pair a WiCAN adapter to start live data and trip logging.
          </Text>
        </View>
      </View>
      <View testID="live-setup" className="mt-section">
        <SectionHeading
          testID="live-setup-heading"
          title="Get set up"
          subtitle="Live speed, RPM, and trip logging start once the adapter connects."
          className="mb-3"
        />
        {setupSteps.map((step, index) => (
          <View
            key={step}
            testID={`live-setup-step-${index + 1}`}
            accessible
            accessibilityLabel={`Step ${index + 1}. ${step}`}
            className={`min-h-14 flex-row items-center gap-3.5 border-border py-2.5 ${index > 0 ? "border-t-hairline" : ""}`}
          >
            <View className="size-8 items-center justify-center rounded-full bg-surface shadow-inset">
              <Text className="text-body font-bold tabular-nums text-text">{index + 1}</Text>
            </View>
            <Text className="flex-1 text-row text-text">{step}</Text>
          </View>
        ))}
      </View>
    </Screen>
  );
}
