import { StyleSheet, Text, View } from "react-native";

/** Placeholder for the Trips tab. Rendered by the `app/trips.tsx` route. */
export function TripsScreen() {
  return (
    <View testID="trips-screen" style={styles.root}>
      <Text testID="trips-title" accessibilityRole="header" style={styles.title}>
        Trips
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 28, fontWeight: "600" },
});
