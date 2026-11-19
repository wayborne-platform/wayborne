import { Text, View } from "react-native";
import { type BandName, bandStyles } from "./band";

/**
 * A raised 48pt circle holding a score in its band's text colour, as at the start of a trip
 * row. The number has the testID, so a scenario can read it.
 */
export function ScoreChip({
  testID,
  score,
  band,
}: {
  testID: string;
  score: number;
  band: BandName;
}) {
  return (
    <View className="size-12 items-center justify-center rounded-full bg-card shadow-raised">
      <Text
        testID={testID}
        className={`text-headline font-bold tabular-nums ${bandStyles[band].text}`}
      >
        {score}
      </Text>
    </View>
  );
}
