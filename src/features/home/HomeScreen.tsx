import { StyleSheet, Text, View } from "react-native";

/** Placeholder for the Home tab. Rendered by the `app/index.tsx` route. */
export function HomeScreen() {
  return (
    <View testID="home-screen" style={styles.root}>
      <Text testID="home-title" accessibilityRole="header" style={styles.title}>
        Home
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 28, fontWeight: "600" },
});
