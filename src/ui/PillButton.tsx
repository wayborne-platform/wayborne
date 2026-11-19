import { Pressable, Text } from "react-native";
import { Icon, type IconName } from "./Icon";

const variants = {
  accent: { box: "bg-primary shadow-accent", text: "text-primary-on" },
  default: { box: "bg-card shadow-raised", text: "text-primary" },
} as const;

/**
 * A round-ended text button with a leading icon (legacy NeoPillButton): `accent` is a primary
 * fill for the one thing to do, `default` a raised card. While `busy` it shows `busyLabel` and
 * takes no presses, without dimming. It grows to fill a row it shares.
 */
export function PillButton({
  testID,
  label,
  busyLabel = label,
  icon,
  variant,
  busy = false,
  onPress,
  accessibilityLabel = label,
}: {
  testID: string;
  label: string;
  busyLabel?: string;
  icon: IconName;
  variant: keyof typeof variants;
  busy?: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  const look = variants[variant];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      className={`min-h-11 flex-1 flex-row items-center justify-center gap-1.75 rounded-full px-3.5 py-3 active:scale-95 ${look.box}`}
    >
      <Icon name={icon} className={`text-icon-xs ${look.text}`} />
      <Text numberOfLines={1} className={`shrink text-body font-semibold ${look.text}`}>
        {busy ? busyLabel : label}
      </Text>
    </Pressable>
  );
}
