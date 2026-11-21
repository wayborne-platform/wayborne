import type { ExpoConfig } from "expo/config";
import { withInfoPlist } from "expo/config-plugins";

// Every ID differs from the legacy app (com.wayborne.mobile, scheme wayborne) so both install side by side.
const variants = {
  development: {
    name: "Wayborne Redo (Dev)",
    id: "com.wayborne.mobile.redo.dev",
    scheme: "wayborne-redo-dev",
  },
  preview: {
    name: "Wayborne Redo (Preview)",
    id: "com.wayborne.mobile.redo.preview",
    scheme: "wayborne-redo-preview",
  },
  production: {
    name: "Wayborne Redo",
    id: "com.wayborne.mobile.redo",
    scheme: "wayborne-redo",
  },
} as const;

type AppVariant = keyof typeof variants;

function isAppVariant(value: string): value is AppVariant {
  return Object.hasOwn(variants, value);
}

/**
 * Reads APP_VARIANT. Unset means development, so a release build must name its variant.
 * Any other value throws, so a typo can never ship under the wrong IDs.
 */
function resolveAppVariant(value = "development"): AppVariant {
  if (isAppVariant(value)) return value;
  throw new Error(
    `APP_VARIANT must be one of ${Object.keys(variants).join(", ")}. Got "${value}".`,
  );
}

const variant = variants[resolveAppVariant(process.env.APP_VARIANT)];

/**
 * Takes "fetch" back out of the iOS background modes. Expo applies expo-task-manager's plugin
 * whenever the package is installed, and it adds "fetch"; background recording needs only the
 * "location" mode, which the expo-location plugin adds.
 */
function withoutBackgroundFetch<Config extends ExpoConfig>(config: Config): Config {
  return {
    ...config,
    ...withInfoPlist(config, (plist) => {
      const modes = plist.modResults.UIBackgroundModes;
      if (Array.isArray(modes))
        plist.modResults.UIBackgroundModes = modes.filter((mode) => mode !== "fetch");
      return plist;
    }),
  };
}

/** Expo app config. Expo CLI evaluates it on every start, export and prebuild. */
const config = {
  name: variant.name,
  slug: "wayborne-redo",
  version: "0.1.0",
  scheme: variant.scheme,
  orientation: "portrait",
  // Follow the system appearance. Without this Android always reports light.
  userInterfaceStyle: "automatic",
  icon: "./assets/icon.png",
  // No expo-updates yet. Every release is a full native build.
  updates: { enabled: false },
  ios: {
    bundleIdentifier: variant.id,
  },
  android: {
    package: variant.id,
    // expo-sensors adds it for its pedometer and ties the motion permission calls to it. Motion
    // sensors at the legacy 10 Hz need no permission, and the app never calls those on Android.
    blockedPermissions: ["android.permission.ACTIVITY_RECOGNITION"],
    adaptiveIcon: {
      foregroundImage: "./assets/icon.png",
      backgroundColor: "#000000",
    },
  },
  plugins: [
    "expo-router",
    // The iOS motion string is the legacy app's (app.json). Asked when the first drive starts.
    [
      "expo-sensors",
      {
        motionPermission:
          "Allow Wayborne to use motion sensors to detect braking, acceleration, and turning events during trips.",
      },
    ],
    [
      "expo-splash-screen",
      {
        image: "./assets/icon.png",
        imageWidth: 200,
        backgroundColor: "#000000",
      },
    ],
    [
      // Background recording keeps an open trip sampling through background location updates:
      // iOS gets the "location" background mode and the Always string, Android background
      // location and the location foreground service (which adds POST_NOTIFICATIONS for its
      // notification). Both strings are the legacy app's (app.json). expo-task-manager's own
      // plugin is left out on purpose: it adds the "fetch" background mode, which nothing uses.
      "expo-location",
      {
        locationWhenInUsePermission:
          "Allow Wayborne to use your location while the app is open to log trips, estimate speed, and show route context.",
        locationAlwaysAndWhenInUsePermission:
          "Allow Wayborne to use background location only when background monitoring is enabled so trips can continue logging while the app is not open.",
        locationAlwaysPermission: false,
        motionUsagePermission: false,
        locationFullAccuracyPermission: false,
        isIosBackgroundLocationEnabled: true,
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
      },
    ],
    [
      // Foreground Bluetooth LE only: no background mode and no restore identifier. Android gets
      // BLUETOOTH_SCAN (flagged neverForLocation) and BLUETOOTH_CONNECT, and location for the scan
      // only up to Android 11. The iOS string and both options are the legacy app's (app.json).
      "react-native-ble-manager",
      {
        bluetoothAlwaysPermission:
          "Allow Wayborne to connect to your WayCAN OBD-II adapter for live vehicle data.",
        neverForLocation: true,
      },
    ],
    // No map plugin. Android's MapLibre Native runs on its defaults (OpenGL, no Google Play
    // services location engine), which its plugin only changes when given options. Its iOS half
    // would add a Podfile hook that needs the MapLibre pod, which package.json keeps out of iOS.
    // iOS draws Apple Maps through react-native-maps, which needs no key and no plugin.
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
} satisfies ExpoConfig;

export default withoutBackgroundFetch(config);
