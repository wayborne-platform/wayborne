import { Text, View } from "react-native";

/**
 * A section title with a one-line explanation under it, set on the page above the section's content.
 * `className` sets the space between the heading and that content.
 */
export function SectionHeading({
  testID,
  title,
  subtitle,
  className,
}: {
  testID: string;
  title: string;
  subtitle: string;
  className: string;
}) {
  return (
    <View testID={testID} className={className}>
      <Text accessibilityRole="header" className="text-section text-text">
        {title}
      </Text>
      <Text className="mt-0.5 text-caption text-text-secondary">{subtitle}</Text>
    </View>
  );
}
