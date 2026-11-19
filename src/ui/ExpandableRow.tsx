import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { Icon, type IconName } from "./Icon";

/**
 * A row inside a panel that opens to show more under it: a raised icon badge, a title and
 * description, a trailing value, and a chevron that turns up when open. The parent owns
 * `expanded`. The row is a button that reports its expanded state; `accessibilityLabel` should
 * say what pressing does. `children` render only while open. Rows after the first take
 * `divided` for the hairline above them.
 */
export function ExpandableRow({
  testID,
  icon,
  title,
  description,
  value,
  valueClassName,
  expanded,
  onToggle,
  accessibilityLabel,
  divided,
  children,
}: {
  testID: string;
  icon: IconName;
  title: string;
  description: string;
  value: string;
  valueClassName: string;
  expanded: boolean;
  onToggle: () => void;
  accessibilityLabel: string;
  divided: boolean;
  children: ReactNode;
}) {
  return (
    <View className={`border-border px-4 ${divided ? "border-t-hairline" : ""}`}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ expanded }}
        onPress={onToggle}
        className="flex-row items-center justify-between gap-3 py-3.5 active:opacity-84"
      >
        <View className="min-w-0 flex-1 flex-row items-center gap-3">
          <View className="size-10 items-center justify-center rounded-full bg-card shadow-raised">
            <Icon name={icon} className="text-icon-xs text-text-secondary" />
          </View>
          <View className="min-w-0 flex-1">
            <Text className="text-row font-semibold text-text">{title}</Text>
            <Text className="mt-0.5 text-caption text-text-secondary">{description}</Text>
          </View>
        </View>
        <View className="flex-row items-center gap-0.75">
          <Text className={`text-value font-bold tabular-nums ${valueClassName}`}>{value}</Text>
          <Icon
            name={expanded ? "chevron-up" : "chevron-right"}
            className="text-icon-sm text-text-muted"
          />
        </View>
      </Pressable>
      {expanded ? children : null}
    </View>
  );
}
