import { NativeTabs } from "expo-router/native-tabs";

/**
 * Root layout. Expo Router renders it around every route and draws the native tab bar.
 * Each trigger's testID is the tab's `id=` selector for scenarios; on Android it is the item's resource id.
 */
export default function RootLayout() {
  return (
    <NativeTabs>
      <NativeTabs.Trigger name="index" testID="home-tab">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="house" md="home" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="trips" testID="trips-tab">
        <NativeTabs.Trigger.Label>Trips</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="map" md="route" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="live" testID="live-tab">
        <NativeTabs.Trigger.Label>Live</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="gauge.with.needle" md="speed" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
