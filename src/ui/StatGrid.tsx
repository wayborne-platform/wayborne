import { Text, View } from "react-native";
import type { MetricTile } from "./MetricTiles";

/**
 * Stats two per row in one raised panel, split by hairlines, each a value over its label. An odd
 * last stat spans the row. Each cell is one accessible element labelled "<label> <value>", with
 * testID `<testID>-<id>`.
 */
export function StatGrid({ testID, stats }: { testID: string; stats: readonly MetricTile[] }) {
  return (
    <View
      testID={testID}
      className="flex-row flex-wrap overflow-hidden rounded-panel bg-card shadow-raised"
    >
      {stats.map((stat, index) => (
        <View
          key={stat.id}
          testID={`${testID}-${stat.id}`}
          accessible
          accessibilityLabel={`${stat.label} ${stat.value}`}
          className={`min-h-20.5 border-border p-4 ${index === stats.length - 1 && index % 2 === 0 ? "w-full" : "w-1/2"} ${index % 2 === 1 ? "border-l-hairline" : ""} ${index >= 2 ? "border-t-hairline" : ""}`}
        >
          <Text className="text-value font-bold tabular-nums text-text">{stat.value}</Text>
          <Text className="mt-1 text-caption text-text-secondary">{stat.label}</Text>
        </View>
      ))}
    </View>
  );
}
