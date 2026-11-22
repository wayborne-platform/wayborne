import { Stack } from "expo-router";
import { startAdapter } from "@/features/adapter";
import { startCheckEngine } from "@/features/diagnostics";
import {
  readDeviceSetting,
  removeDeviceSetting,
  startTripRecorder,
  writeDeviceSetting,
} from "@/features/drive";
import { ConnectedBanner } from "@/features/live";
import { startLiveActivity } from "@/features/liveActivity";
import { watchLocationPermission } from "@/features/location";
import { loadSettings } from "@/features/settings";
import { loadFirstRun, useLaunchDestination } from "@/features/setup";
import { useWhileMounted } from "@/lib/useWhileMounted";
import { UiRoot } from "@/ui/UiRoot";

/** A link straight to a trip or to Settings still opens over the tabs, so back and close land on them. */
export const unstable_settings = { initialRouteName: "(tabs)" };

// Before anything renders, so the first frame already has the stored appearance and the launch
// gate already knows whether onboarding or car setup comes first.
loadSettings();
loadFirstRun();

/** Starts the adapter session with the saved adapter kept in the device settings. */
function startAdapterSession() {
  return startAdapter({
    read: readDeviceSetting,
    write: writeDeviceSetting,
    remove: removeDeviceSetting,
  });
}

/**
 * Root layout on every platform: a stack with the tabs at the bottom, the trip screen and the
 * trip map above them, each sliding up full screen as the legacy trip detail and map did, the
 * Settings menu, which fades in over whatever opened it, and first run's onboarding and car setup.
 * The launch gate guards them in the legacy order: only onboarding until the terms are accepted,
 * then only car setup while the first-run setup is open, otherwise the tabs and everything over
 * them, car setup included as a rerun. A guarded route, a link's included, redirects to the open
 * one. It starts the trip recorder and the trip Live Activity that follows it, the adapter
 * session and its check engine reads, keeps the location permission current for as long as the
 * app runs, and shows the "Connected!" banner over everything.
 */
export default function RootLayout() {
  useWhileMounted(startTripRecorder);
  useWhileMounted(startLiveActivity);
  useWhileMounted(startAdapterSession);
  useWhileMounted(startCheckEngine);
  useWhileMounted(watchLocationPermission);
  const { screen } = useLaunchDestination();
  return (
    <UiRoot>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={screen === "tabs"}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="trip/[id]/index"
            options={{ presentation: "fullScreenModal", animation: "slide_from_bottom" }}
          />
          <Stack.Screen
            name="trip/[id]/map"
            options={{ presentation: "fullScreenModal", animation: "slide_from_bottom" }}
          />
          <Stack.Screen
            name="settings"
            options={{ presentation: "transparentModal", animation: "fade" }}
          />
        </Stack.Protected>
        <Stack.Protected guard={screen === "onboarding"}>
          <Stack.Screen name="onboarding" options={{ animation: "none" }} />
        </Stack.Protected>
        <Stack.Protected guard={screen !== "onboarding"}>
          <Stack.Screen
            name="car-setup"
            options={{ presentation: "fullScreenModal", animation: "none" }}
          />
        </Stack.Protected>
      </Stack>
      <ConnectedBanner />
    </UiRoot>
  );
}
