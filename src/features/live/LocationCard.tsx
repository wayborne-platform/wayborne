import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  openLocationSettings,
  requestLocationPermission,
  useLocationPermission,
} from "@/features/location";

/**
 * The legacy location permission card (components/LocationPermissionCard.tsx), shown on Live
 * while location is off and hidden once it is granted or before it has been read. Its action
 * asks for foreground location, or opens phone Settings when the system will not ask again. A
 * request that leaves location off, or fails, shows an error that screen readers announce as an
 * alert. The card's parts have testIDs `live-location`, `-body`, `-action` and `-error`.
 */
export function LocationCard() {
  const permission = useLocationPermission();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (permission === null || permission.status === "granted") return null;
  const settings = permission.status === "denied" && !permission.canAskAgain;

  const allow = async () => {
    setBusy(true);
    setError(null);
    try {
      if (settings) await openLocationSettings();
      else if ((await requestLocationPermission()).status !== "granted")
        setError("Location is still off. You can keep using Live without GPS routes.");
    } catch {
      setError("Could not enable location. Try again or allow location in phone Settings.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View
      testID="live-location"
      className="mb-4 w-full gap-1 rounded-panel-lg bg-card px-panel pt-panel shadow-raised"
    >
      <Text className="text-headline font-semibold text-text">Add GPS routes to your drives</Text>
      <Text testID="live-location-body" className="text-body text-text-secondary">
        Location is off, so trips have no GPS route or location-based speed.{" "}
        {settings
          ? "Allow location in phone Settings, then return to Live."
          : "Allow location while using the app to record them."}
      </Text>
      {error === null ? null : (
        <Text
          testID="live-location-error"
          accessibilityRole="alert"
          className="text-body text-error-text"
        >
          {error}
        </Text>
      )}
      <Pressable
        testID="live-location-action"
        accessibilityRole="button"
        accessibilityState={{ disabled: busy }}
        disabled={busy}
        onPress={() => void allow()}
        className="min-h-11 justify-center py-3 active:opacity-60"
      >
        <Text className="text-body font-semibold text-primary">
          {busy ? "Opening…" : settings ? "Open location settings" : "Allow location"}
        </Text>
      </Pressable>
    </View>
  );
}
