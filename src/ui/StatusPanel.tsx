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
 * a message, and an optional error line under it. Screen readers hear it as one element whose
 * label joins the three. The title has its own testID, `<testID>-title`.
 */
export function StatusPanel({
  testID,
  icon,
  tone,
  title,
  message,
  error = null,
}: {
  testID: string;
  icon: IconName;
  tone: StatusTone;
  title: string;
  message: string;
  error?: string | null;
}) {
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={[`${title}.`, message, error].filter(Boolean).join(" ")}
      className="w-full flex-row items-start gap-3.5 rounded-panel-lg bg-card p-panel shadow-raised"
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
  );
}
