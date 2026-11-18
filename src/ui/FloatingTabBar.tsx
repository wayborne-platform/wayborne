import type { BottomTabBarProps } from "expo-router/js-tabs";
import { Pressable, Text, View } from "react-native";
import { Icon, type IconName } from "./Icon";

/** One tab in the floating bar. `name` is the route's file name under app/, such as "index". */
export type FloatingTab = { name: string; title: string; icon: IconName; testID: string };

/**
 * The Android tab bar: a raised, opaque bar floating 20pt above the bottom and sides, with an icon
 * and a small label per tab in the primary colour when selected. Pass it to `Tabs` as `tabBar`.
 * Screens leave room for it through `Screen`.
 */
export function FloatingTabBar({
  state,
  emitter,
  navigateToTab,
  tabs,
}: BottomTabBarProps & { tabs: readonly FloatingTab[] }) {
  return (
    <View className="absolute inset-x-5 bottom-safe-or-5 h-tab-bar flex-row items-center rounded-tab-bar border border-transparent bg-nav-background py-2 shadow-raised">
      {state.routes.map((route, index) => {
        const tab = tabs.find(({ name }) => name === route.name);
        if (!tab) return null;
        const selected = state.index === index;
        const tint = selected ? "text-primary" : "text-text-secondary";
        return (
          <Pressable
            key={route.key}
            testID={tab.testID}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={tab.title}
            className="flex-1 items-center justify-center px-1 active:opacity-20"
            onPress={() => {
              const event = emitter.emit({
                type: "tabPress",
                target: route.key,
                canPreventDefault: true,
              });
              if (!selected && !event.defaultPrevented) navigateToTab(route.key);
            }}
          >
            <Icon name={tab.icon} className={`text-icon-lg ${tint}`} />
            <Text className={`mt-0.5 shrink text-center text-tab ${tint}`}>{tab.title}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
