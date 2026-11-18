import "./tokens.css";
import type { ReactNode } from "react";
import { StatusBar, StyleSheet } from "react-native";
import { SafeAreaListener } from "react-native-safe-area-context";
import { Uniwind, useUniwind } from "uniwind";

/**
 * Wraps the whole app once, in the root layout. Loading it loads the design tokens, and it hands
 * the device's safe-area insets to Uniwind so classes such as `pt-safe` and `bottom-safe-or-5` work.
 * The theme follows the system appearance; `Uniwind.setTheme` can override it later, and the
 * status bar icons follow whichever theme is active.
 */
export function UiRoot({ children }: { children: ReactNode }) {
  const { theme } = useUniwind();
  return (
    <SafeAreaListener
      style={StyleSheet.absoluteFill}
      onChange={({ insets }) => Uniwind.updateInsets(insets)}
    >
      <StatusBar barStyle={theme === "dark" ? "light-content" : "dark-content"} />
      {children}
    </SafeAreaListener>
  );
}
