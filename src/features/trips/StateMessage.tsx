import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { Icon, type IconName } from "@/ui/Icon";

/** A centred state: an icon, a title, a message, and an optional action under them. */
export function StateMessage({
  testID,
  icon,
  iconClassName,
  title,
  body,
  children = null,
}: {
  testID: string;
  icon: IconName;
  iconClassName: string;
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <View testID={testID} className="flex-1 items-center justify-center px-3">
      <Icon name={icon} className={`text-icon-state ${iconClassName}`} />
      <Text className="mt-3.5 text-center text-value font-semibold text-text">{title}</Text>
      <Text className="mt-2 text-center text-message text-text-secondary">{body}</Text>
      {children}
    </View>
  );
}
