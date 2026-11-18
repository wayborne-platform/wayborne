import { Text, View } from "react-native";

/** One cell of a readout grid. `unit` is drawn smaller after the value; `spokenUnit` replaces it for screen readers. */
export type Readout = {
  id: string;
  label: string;
  value: string;
  unit: string | null;
  spokenUnit: string | null;
};

/**
 * Live values in one raised panel, two per row, split by hairlines. Each cell is one accessible
 * element labelled "<label> <value> <spoken unit>", with testID `<testID>-<id>`.
 */
export function ReadoutGrid({
  testID,
  readouts,
  className,
}: {
  testID: string;
  readouts: readonly Readout[];
  className: string;
}) {
  return (
    <View
      testID={testID}
      className={`flex-row flex-wrap overflow-hidden rounded-panel-lg bg-card shadow-raised ${className}`}
    >
      {readouts.map((readout, index) => (
        <View
          key={readout.id}
          testID={`${testID}-${readout.id}`}
          accessible
          accessibilityLabel={[readout.label, readout.value, readout.spokenUnit]
            .filter(Boolean)
            .join(" ")}
          className={`w-1/2 border-border px-panel py-3.5 ${index % 2 === 1 ? "border-l-hairline" : ""} ${index >= 2 ? "border-t-hairline" : ""}`}
        >
          <Text numberOfLines={1} className="text-caption font-semibold text-text-secondary">
            {readout.label}
          </Text>
          <Text className="mt-0.5 text-value-lg tabular-nums text-text">
            {readout.value}
            {readout.unit === null ? null : (
              <Text className="text-body font-semibold text-text-secondary"> {readout.unit}</Text>
            )}
          </Text>
        </View>
      ))}
    </View>
  );
}
