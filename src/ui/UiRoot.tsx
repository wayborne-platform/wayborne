import "./tokens.css";
import type { ReactNode } from "react";
import { StatusBar, StyleSheet } from "react-native";
import { SafeAreaListener } from "react-native-safe-area-context";
import { Uniwind, useUniwind } from "uniwind";

/**
 * Wraps the whole app once, in the root layout. Loading it loads the design tokens, and it hands
 * the device's safe-area insets to Uniwind so classes such as `pt-safe` and `bottom-safe-or-5` work.
 * The theme is whichever the Settings appearance picked through `Uniwind.setTheme` (the system
 * appearance unless the driver chose Light or Dark), and the status bar icons follow it.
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
