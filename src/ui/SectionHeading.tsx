import { Text, View } from "react-native";

/**
 * A section title, with an optional one-line explanation under it, set on the page above the
 * section's content. `className` sets the space between the heading and that content. The
 * subtitle has testID `<testID>-subtitle`.
 */
export function SectionHeading({
  testID,
  title,
  subtitle = null,
  className,
}: {
  testID: string;
  title: string;
  subtitle?: string | null;
  className: string;
}) {
  return (
    <View testID={testID} className={className}>
      <Text accessibilityRole="header" className="text-section text-text">
        {title}
      </Text>
      {subtitle === null ? null : (
        <Text testID={`${testID}-subtitle`} className="mt-0.5 text-caption text-text-secondary">
          {subtitle}
        </Text>
      )}
    </View>
  );
}
