import { Pressable, View } from "react-native";
import { Icon, type IconName } from "./Icon";

/** The icon colour of each tone. */
const tones = {
  primary: "text-primary",
  success: "text-success",
  muted: "text-text-secondary",
} as const;

/**
 * A round toolbar button for a screen header: a raised 38pt circle with a 20pt primary icon,
 * inside a 44pt touch target, dimming to 60% while pressed (legacy HomeHeader.tsx
 * HeaderIconButton). The 3pt the target overhangs the circle is why a header row of them pulls in
 * by 3pt on its outer side. Home's Settings and check engine buttons are two. `badge` adds the
 * legacy red 10pt dot, ringed in the card colour, at the circle's top right, such as when the last
 * check found codes; it has the testID `<testID>-badge`. `tone` colours the icon: primary by
 * default, success or secondary text, as Live's background logging button is on and off.
 */
export function HeaderIconButton({
  testID,
  icon,
  accessibilityLabel,
  onPress,
  badge = false,
  tone = "primary",
}: {
  testID: string;
  icon: IconName;
  accessibilityLabel: string;
  onPress: () => void;
  badge?: boolean;
  tone?: keyof typeof tones;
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
        <Icon name={icon} className={`text-icon-sm ${tones[tone]}`} />
      </View>
      {badge ? (
        <View
          testID={`${testID}-badge`}
          className="absolute top-1 right-1 size-2.5 rounded-full border-2 border-card bg-error"
        />
      ) : null}
    </Pressable>
  );
}
