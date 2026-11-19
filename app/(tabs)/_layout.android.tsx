import { Tabs } from "expo-router/js-tabs";
import { FloatingTabBar, type FloatingTab } from "@/ui/FloatingTabBar";

const tabs = [
  { name: "index", title: "Home", icon: "home", testID: "home-tab" },
  { name: "trips", title: "Trips", icon: "map", testID: "trips-tab" },
  { name: "live", title: "Live", icon: "connection", testID: "live-tab" },
] as const satisfies readonly FloatingTab[];

/**
 * The tabs on Android: the three tab screens under the custom floating tab bar.
 * Every other platform uses `_layout.tsx`, the system tab bar. Each tab's testID is its `id=` selector for scenarios.
 */
export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} tabs={tabs} />}
      screenOptions={{ headerShown: false }}
    >
      {tabs.map((tab) => (
        <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.title }} />
      ))}
    </Tabs>
  );
}
