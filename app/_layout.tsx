import { Stack } from "expo-router";
import { startTripRecorder } from "@/features/drive";
import { watchLocationPermission } from "@/features/location";
import { useWhileMounted } from "@/lib/useWhileMounted";
import { UiRoot } from "@/ui/UiRoot";

/** A link straight to a trip still opens over the tabs, so back and close land on them. */
export const unstable_settings = { initialRouteName: "(tabs)" };

/**
 * Root layout on every platform: a stack with the tabs at the bottom and the trip screen above
 * them, sliding up full screen as the legacy trip detail did. It starts the trip recorder and keeps
 * the location permission current for as long as the app runs.
 */
export default function RootLayout() {
  useWhileMounted(startTripRecorder);
  useWhileMounted(watchLocationPermission);
  return (
    <UiRoot>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="trip/[id]"
          options={{ presentation: "fullScreenModal", animation: "slide_from_bottom" }}
        />
      </Stack>
    </UiRoot>
  );
}
