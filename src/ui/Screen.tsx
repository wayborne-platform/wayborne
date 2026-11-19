import type { ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";

/**
 * The page of a tab screen. It fills the screen with the page colour, scrolls, keeps the 20pt
 * page margin, and leaves room for the status bar and the tab bar. The page pads for the status
 * bar outside the scroll view, so scrolled content stops at the status bar's bottom edge. On
 * Android the content pads for the floating bar from `FloatingTabBar`. On iOS the scroll view
 * still runs under the native tab bar and lets the system inset it there.
 */
export function Screen({ testID, children }: { testID: string; children: ReactNode }) {
  return (
    <View className="flex-1 bg-background pt-safe">
      <ScrollView
        testID={testID}
        className="flex-1"
        contentContainerClassName="grow px-page android:pb-safe-offset-tab-clearance ios:pb-5"
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>
    </View>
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
