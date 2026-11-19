import { Stack } from "expo-router";
import { startTripRecorder } from "@/features/drive";
import { watchLocationPermission } from "@/features/location";
import { loadSettings } from "@/features/settings";
import { useWhileMounted } from "@/lib/useWhileMounted";
import { UiRoot } from "@/ui/UiRoot";

/** A link straight to a trip or to Settings still opens over the tabs, so back and close land on them. */
export const unstable_settings = { initialRouteName: "(tabs)" };

// Before anything renders, so the first frame already has the stored appearance.
loadSettings();

/**
 * Root layout on every platform: a stack with the tabs at the bottom, the trip screen above
 * them, sliding up full screen as the legacy trip detail did, and the Settings menu, which fades
 * in over whatever opened it. It starts the trip recorder and keeps the location permission
 * current for as long as the app runs.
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
        <Stack.Screen
          name="settings"
          options={{ presentation: "transparentModal", animation: "fade" }}
        />
      </Stack>
    </UiRoot>
  );
}
