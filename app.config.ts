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
    adaptiveIcon: {
      foregroundImage: "./assets/icon.png",
      backgroundColor: "#000000",
    },
  },
  plugins: [
    "expo-router",
    [
      "expo-splash-screen",
      {
        image: "./assets/icon.png",
        imageWidth: 200,
        backgroundColor: "#000000",
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
} satisfies ExpoConfig;
