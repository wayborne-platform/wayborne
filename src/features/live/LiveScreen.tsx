import { StyleSheet, Text, View } from "react-native";

/** Placeholder for the Live tab. Rendered by the `app/live.tsx` route. */
export function LiveScreen() {
  return (
    <View testID="live-screen" style={styles.root}>
      <Text testID="live-title" accessibilityRole="header" style={styles.title}>
        Live
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 28, fontWeight: "600" },
});
