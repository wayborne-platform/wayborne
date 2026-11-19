import { Pressable, Text, View } from "react-native";
import { Icon } from "./Icon";

/**
 * One adapter in a list of nearby adapters (legacy AdapterSelectionModal.tsx): a well with a
 * Bluetooth icon (connected-style for the saved adapter), the name, its signal and whether it is
 * saved, and a trailing "Connect", or "Connecting…" while `connecting`. Pressing it connects.
 * Screen readers hear "Connect to <name>". The name has the testID `<testID>-name`.
 */
export function AdapterRow({
  testID,
  name,
  rssi,
  saved,
  connecting,
  disabled,
  onPress,
}: {
  testID: string;
  name: string;
  rssi: number | null;
  saved: boolean;
  connecting: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`Connect to ${name}`}
      accessibilityState={{ disabled, busy: connecting }}
      disabled={disabled}
      onPress={onPress}
      className="min-h-16.5 flex-row items-center gap-3 rounded-button bg-surface px-3.5 py-3 shadow-inset active:opacity-85"
    >
      <Icon
        name={saved ? "bluetooth-connect" : "bluetooth"}
        className="text-icon-sm text-primary"
      />
      <View className="flex-1">
        <Text testID={`${testID}-name`} className="text-body font-semibold text-text">
          {name}
        </Text>
        <Text className="mt-1 text-small text-text-secondary">
          {rssi === null ? "signal unavailable" : `${rssi} dBm`}
          {saved ? " · saved" : " · unpaired"}
        </Text>
      </View>
      <Text className="text-subtitle font-semibold text-primary">
        {connecting ? "Connecting…" : "Connect"}
      </Text>
    </Pressable>
  );
}
