import type { ReactNode } from "react";
import { ScrollView, Text } from "react-native";

/**
 * The page of a tab screen. It fills the screen with the page colour, scrolls, keeps the 20pt
 * page margin, and leaves room for the status bar and the tab bar. On Android it pads for the
 * floating bar from `FloatingTabBar`. On iOS the scroll view lets the system inset it for the
 * status bar and the native tab bar.
 */
export function Screen({ testID, children }: { testID: string; children: ReactNode }) {
  return (
    <ScrollView
      testID={testID}
      className="flex-1 bg-background"
      contentContainerClassName="grow px-page android:pt-safe android:pb-safe-offset-tab-clearance ios:pb-5"
      contentInsetAdjustmentBehavior="automatic"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  );
}

/** The large title at the top of a tab screen, announced as a header. */
export function ScreenTitle({ testID, children }: { testID: string; children: string }) {
  return (
    <Text testID={testID} accessibilityRole="header" className="text-title text-text">
      {children}
    </Text>
  );
}
