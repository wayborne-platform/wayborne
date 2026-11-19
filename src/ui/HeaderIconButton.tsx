import { Pressable, View } from "react-native";
import { Icon, type IconName } from "./Icon";

/**
 * A round toolbar button for a screen header: a raised 38pt circle with a 20pt primary icon,
 * inside a 44pt touch target, dimming to 60% while pressed (legacy HomeHeader.tsx
 * HeaderIconButton). The 3pt the target overhangs the circle is why a header row of them pulls in
 * by 3pt on its outer side. Home's Settings button is one.
 */
export function HeaderIconButton({
  testID,
  icon,
  accessibilityLabel,
  onPress,
}: {
  testID: string;
  icon: IconName;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      className="size-11 items-center justify-center active:opacity-60"
    >
      <View className="size-9.5 items-center justify-center rounded-full bg-card shadow-raised">
        <Icon name={icon} className="text-icon-sm text-primary" />
      </View>
    </Pressable>
  );
}
