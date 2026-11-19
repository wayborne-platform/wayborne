import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { Icon, type IconName } from "./Icon";

const toneClasses = {
  success: "text-success",
  primary: "text-primary",
  error: "text-error",
  neutral: "text-text-secondary",
} as const;

/** The colour of a status icon. */
export type StatusTone = keyof typeof toneClasses;

/**
 * A raised panel that states where something stands: a raised badge with a tinted icon, a title,
 * a message, and an optional error line under it. Screen readers hear those as one element whose
 * label joins the three. The title has its own testID, `<testID>-title`. `actions`, such as a row
 * of buttons, sit under them inside the panel and stay separate controls.
 */
export function StatusPanel({
  testID,
  icon,
  tone,
  title,
  message,
  error = null,
  actions = null,
}: {
  testID: string;
  icon: IconName;
  tone: StatusTone;
  title: string;
  message: string;
  error?: string | null;
  actions?: ReactNode;
}) {
  return (
    <View className="w-full rounded-panel-lg bg-card p-panel shadow-raised">
      <View
        testID={testID}
        accessible
        accessibilityLabel={[`${title}.`, message, error].filter(Boolean).join(" ")}
        className="w-full flex-row items-start gap-3.5"
      >
        <View className="size-11 items-center justify-center rounded-full bg-card shadow-raised">
          <Icon name={icon} className={`text-icon-md ${toneClasses[tone]}`} />
        </View>
        <View className="min-w-0 flex-1">
          <Text testID={`${testID}-title`} className="mb-0.5 text-headline font-semibold text-text">
            {title}
          </Text>
          <Text className="text-body text-text-secondary">{message}</Text>
          {error === null ? null : (
            <Text numberOfLines={2} className="mt-1.5 text-caption text-error-text">
              {error}
            </Text>
          )}
        </View>
      </View>
      {actions === null ? null : <View className="mt-4 flex-row gap-2.5">{actions}</View>}
    </View>
  );
}
