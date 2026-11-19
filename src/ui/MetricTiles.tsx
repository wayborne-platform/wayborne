import { Text, View } from "react-native";

/** One tile: a value over its label. */
export type MetricTile = { id: string; label: string; value: string };

/**
 * A row of equal tiles in one raised panel, split by hairlines, each a value over its label, as
 * the trip screen's duration, distance and events. Each tile is one accessible element labelled
 * "<label> <value>", with testID `<testID>-<id>`.
 */
export function MetricTiles({
  testID,
  tiles,
  className,
}: {
  testID: string;
  tiles: readonly MetricTile[];
  className: string;
}) {
  return (
    <View testID={testID} className={`flex-row rounded-panel bg-card shadow-raised ${className}`}>
      {tiles.map((tile, index) => (
        <View
          key={tile.id}
          testID={`${testID}-${tile.id}`}
          accessible
          accessibilityLabel={`${tile.label} ${tile.value}`}
          className={`flex-1 border-border px-4 py-3.5 ${index > 0 ? "border-l-hairline" : ""}`}
        >
          {/* One line, shrunk to fit: Android splits a word too long for the tile. */}
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            className="text-value font-bold tabular-nums text-text"
          >
            {tile.value}
          </Text>
          <Text className="mt-0.5 text-caption font-medium text-text-secondary">{tile.label}</Text>
        </View>
      ))}
    </View>
  );
}
