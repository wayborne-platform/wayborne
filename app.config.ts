import type { ExpoConfig } from "expo/config";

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

/** Expo app config. Expo CLI evaluates it on every start, export and prebuild. */
export default {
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
      // Foreground location only: no background permission, no foreground service, no "always"
      // string, no motion. The when-in-use string is the legacy app's (app.json).
      "expo-location",
      {
        locationWhenInUsePermission:
          "Allow Wayborne to use your location while the app is open to log trips, estimate speed, and show route context.",
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
        motionUsagePermission: false,
        locationFullAccuracyPermission: false,
        isAndroidBackgroundLocationEnabled: false,
        isAndroidForegroundServiceEnabled: false,
      },
    ],
    [
      // Foreground Bluetooth LE only: no background mode and no restore identifier. Android gets
      // BLUETOOTH_SCAN (flagged neverForLocation) and BLUETOOTH_CONNECT, and location for the scan
      // only up to Android 11. The iOS string and both options are the legacy app's (app.json).
      "react-native-ble-manager",
      {
        bluetoothAlwaysPermission:
          "Allow Wayborne to connect to your WiCAN OBD-II adapter for live vehicle data.",
        neverForLocation: true,
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
} satisfies ExpoConfig;
