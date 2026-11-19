import { NativeTabs } from "expo-router/native-tabs";
import { useCSSVariable } from "uniwind";
import { startTripRecorder } from "@/features/drive";
import { useWhileMounted } from "@/lib/useWhileMounted";
import { UiRoot } from "@/ui/UiRoot";

/**
 * Root layout on iOS (and any platform without its own file): the system tab bar with SF Symbols,
 * tinted with the primary colour. Nothing else styles the bar, so iOS 26 draws it with Liquid Glass.
 * It starts the trip recorder for as long as the app runs.
 * Android uses `_layout.android.tsx`. Each trigger's testID is its `id=` selector for scenarios.
 */
export default function RootLayout() {
  useWhileMounted(startTripRecorder);
  const primary = useCSSVariable("--color-primary");
  return (
    <UiRoot>
      <NativeTabs tintColor={typeof primary === "string" ? primary : undefined}>
        <NativeTabs.Trigger name="index" testID="home-tab">
          <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={{ default: "house", selected: "house.fill" }} />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="trips" testID="trips-tab">
          <NativeTabs.Trigger.Label>Trips</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={{ default: "map", selected: "map.fill" }} />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="live" testID="live-tab">
          <NativeTabs.Trigger.Label>Live</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="antenna.radiowaves.left.and.right" />
        </NativeTabs.Trigger>
      </NativeTabs>
    </UiRoot>
  );
}
