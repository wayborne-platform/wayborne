import { useState } from "react";
import { ActivityIndicator, Alert, Switch, Text, View } from "react-native";
import { useCSSVariable } from "uniwind";
import { useBackgroundRecording } from "@/features/drive";
import { Icon } from "@/ui/Icon";
import {
  backgroundStatus,
  turnOffBackgroundRecording,
  turnOnBackgroundRecording,
} from "./backgroundRecording";

/** "Never", "Just now", "5m ago", "3h ago" or "2d ago" (legacy BackgroundMonitoringCard formatLastUpdate). */
function sinceLastUpdate(at: number | null) {
  if (at === null) return "Never";
  const minutes = Math.floor((Date.now() - at) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

/** A colour token's value, for the stock Switch, which takes colours rather than classes. */
function useColour(token: string) {
  const value = useCSSVariable(token);
  return typeof value === "string" ? value : undefined;
}

/**
 * Settings' Background Monitoring card, as the legacy BackgroundMonitoringCard: the setting on a
 * stock Switch, a description, a status box with when a background delivery last recorded and
 * whether background location runs, with why not when it could not start, and a warning strip
 * while it is on. Turning it on confirms
 * first, then asks for the permissions; every outcome is an alert with the legacy card's copy. A
 * spinner stands in for the switch while the request runs. Preserved: the warning text is the
 * warning colour on its own tint, under 2:1 in light mode.
 */
export function BackgroundMonitoringCard() {
  const enabled = useBackgroundRecording((background) => background.enabled);
  const service = useBackgroundRecording((background) => background.service);
  const running = service.status === "running";
  const problem = enabled ? backgroundStatus(service).detail : null;
  const lastUpdate = useBackgroundRecording((background) => background.lastUpdate);
  const [busy, setBusy] = useState(false);
  const primary = useColour("--color-primary");
  const track = useColour("--color-primary-track");
  const border = useColour("--color-border");
  const thumbOff = useColour("--color-text-secondary");

  const turnOn = async () => {
    setBusy(true);
    const result = await turnOnBackgroundRecording();
    setBusy(false);
    if (result.ok)
      Alert.alert(
        "Background Monitoring Enabled",
        "Wayborne will continue collecting trip data when possible while the phone remains connected to the adapter.",
      );
    else
      Alert.alert("Failed to Enable", `Could not enable background monitoring: ${result.message}`);
  };

  const onChange = (on: boolean) => {
    if (busy) return;
    if (on) {
      Alert.alert(
        "Enable Background Monitoring",
        "Wayborne can keep trip logging active when you switch apps if background permissions are allowed. Keep the paired WayCAN nearby. This may affect battery life.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Enable", onPress: () => void turnOn() },
        ],
      );
      return;
    }
    const result = turnOffBackgroundRecording();
    if (result.ok)
      Alert.alert(
        "Background Monitoring Disabled",
        "Wayborne will only collect trip data while the app is open.",
      );
    else
      Alert.alert(
        "Failed to Disable",
        `Could not disable background monitoring: ${result.message}`,
      );
  };

  return (
    <View testID="settings-background" className="my-2 rounded-card bg-card p-4 shadow-raised">
      <View className="mb-2 flex-row items-center">
        <Icon
          name="car-connected"
          className={`text-icon-lg ${enabled ? "text-primary" : "text-text-secondary"}`}
        />
        <Text className="ml-3 flex-1 text-row font-semibold text-text">Background Monitoring</Text>
        {busy ? (
          <ActivityIndicator testID="settings-background-busy" size="small" color={primary} />
        ) : (
          <Switch
            testID="settings-background-switch"
            accessibilityLabel="Background Monitoring"
            value={enabled}
            onValueChange={onChange}
            trackColor={{ false: border, true: track }}
            thumbColor={enabled ? primary : thumbOff}
          />
        )}
      </View>
      <Text
        testID="settings-background-description"
        className="mb-3 text-subtitle text-text-secondary"
      >
        {enabled
          ? "Background tasks are enabled. Keep the paired WayCAN nearby for vehicle data; without it, nothing is logged."
          : "Enable to keep trip logging active when switching apps, subject to phone background limits."}
      </Text>
      <View className="mt-2 rounded-chip bg-status-well p-3">
        <View
          testID="settings-background-last-update"
          accessible
          accessibilityLabel={`Last Update: ${sinceLastUpdate(lastUpdate)}`}
          className="mb-1.5 flex-row items-center justify-between"
        >
          <Text className="text-caption font-medium text-text-secondary">Last Update:</Text>
          <Text className="text-caption text-text">{sinceLastUpdate(lastUpdate)}</Text>
        </View>
        <View
          testID="settings-background-location-updates"
          accessible
          accessibilityLabel={`Location Updates: ${running ? "Registered" : "Not registered"}`}
          className="mb-1.5 flex-row items-center justify-between"
        >
          <Text className="text-caption font-medium text-text-secondary">Location Updates:</Text>
          <View className="flex-row items-center gap-1">
            <Icon
              name={running ? "check-circle" : "close-circle"}
              className={`text-icon-3xs ${running ? "text-success" : "text-error"}`}
            />
            <Text className="text-caption text-text">
              {running ? "Registered" : "Not registered"}
            </Text>
          </View>
        </View>
        {problem === null ? null : (
          <Text
            testID="settings-background-problem"
            className="mb-1.5 text-caption text-text-secondary"
          >
            {problem}
          </Text>
        )}
      </View>
      {enabled ? (
        <View
          testID="settings-background-warning"
          className="mt-2 flex-row items-center rounded-bar bg-warning-strip p-2"
        >
          <Icon name="battery-alert" className="text-icon-3xs text-warning" />
          <Text className="ml-1.5 flex-1 text-small leading-4 font-medium text-warning">
            Battery saver, OS limits, or losing Bluetooth can pause vehicle data. Nothing is logged
            until the WayCAN answers again.
          </Text>
        </View>
      ) : null}
    </View>
  );
}
