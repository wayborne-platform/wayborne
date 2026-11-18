import { Text, View } from "react-native";
import { Icon } from "@/ui/Icon";
import { Screen, ScreenTitle } from "@/ui/Screen";

/** The Trips tab before any trip is recorded: the title, the trip count, and an empty state. Rendered by the `app/trips.tsx` route. */
export function TripsScreen() {
  return (
    <Screen testID="trips-screen">
      <View className="pt-2 pb-3">
        <ScreenTitle testID="trips-title">Trips</ScreenTitle>
        <Text testID="trips-subtitle" className="mt-0.5 text-body font-medium text-text-secondary">
          0 completed trips
        </Text>
      </View>
      <View testID="trips-empty" className="flex-1 items-center justify-center px-3">
        <Icon name="road-variant" className="text-icon-state text-text-muted" />
        <Text className="mt-3.5 text-center text-value font-semibold text-text">No trips yet</Text>
        <Text className="mt-2 text-center text-message text-text-secondary">
          Complete a Live drive to see trip summaries, scores, and coaching here.
        </Text>
      </View>
    </Screen>
  );
}
