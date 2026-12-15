// oxlint's type-aware pass and tsc ignore tsconfig `types` here, so Node's types are referenced.
/// <reference types="node" />
import fs from "node:fs";
import path from "node:path";
import type { ExpoConfig } from "expo/config";
import { withDangerousMod, withInfoPlist, withXcodeProject } from "expo/config-plugins";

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
 * The EAS project link, from env so the repo holds no account values. The release workflow sets
 * both from GitHub environment variables. Unset or empty leaves the app unlinked, which local dev
 * and CI need. The Live Activity extension needs no entry here: expo-widgets adds it, with its app
 * group, to `extra.eas.build.experimental.ios.appExtensions`, where EAS reads extension targets.
 */
const easProjectId = process.env.EAS_PROJECT_ID?.trim();
const easOwner = process.env.EAS_PROJECT_OWNER?.trim();

/**
 * Sets the iOS background modes background recording needs: "location", which the expo-location
 * plugin adds, and "bluetooth-central", added here (the legacy app had both, app.json). Without
 * "bluetooth-central" iOS suspends most Bluetooth work while the app is in the background, so an
 * open trip could not keep reading the adapter. It also takes out "fetch": Expo applies
 * expo-task-manager's plugin whenever the package is installed, and it adds "fetch", which
 * nothing uses.
 */
function withBackgroundModes<Config extends ExpoConfig>(config: Config): Config {
  return {
    ...config,
    ...withInfoPlist(config, (plist) => {
      const modes = plist.modResults.UIBackgroundModes;
      const kept = Array.isArray(modes) ? modes.filter((mode) => mode !== "fetch") : [];
      plist.modResults.UIBackgroundModes = kept.includes("bluetooth-central")
        ? kept
        : [...kept, "bluetooth-central"];
      return plist;
    }),
  };
}

/** The widget extension target expo-widgets adds for the Live Activity. */
const widgetTarget = "ExpoWidgetsTarget";
/** The logo's sizes in the Live Activity, in points: Lock Screen, expanded, minimal, compact. */
const widgetLogoSizes = [56, 48, 26, 24] as const;

/**
 * Gives the widget extension the Wayborne logo as asset catalog images `WayborneLogo<points>`, one
 * per size the Live Activity draws it at, each at 2x and 3x from assets/live-activity/: Apple warns
 * that an image larger than its presentation can stop an activity from starting. expo-widgets'
 * target compiles no Resources phase, so a script phase compiles the catalog with actool (as the
 * t3code app does). Applied before the plugins list, so its mods run after expo-widgets' mods,
 * which create the target and wipe its folder.
 */
function withWidgetLogo<Config extends ExpoConfig>(config: Config): Config {
  const withFiles = withDangerousMod(config, [
    "ios",
    (dangerous) => {
      const { projectRoot, platformProjectRoot } = dangerous.modRequest;
      const catalog = path.join(platformProjectRoot, widgetTarget, "Assets.xcassets");
      const info = { author: "expo", version: 1 };
      fs.mkdirSync(catalog, { recursive: true });
      fs.writeFileSync(path.join(catalog, "Contents.json"), JSON.stringify({ info }, null, 2));
      for (const size of widgetLogoSizes) {
        const set = path.join(catalog, `WayborneLogo${size}.imageset`);
        fs.mkdirSync(set, { recursive: true });
        const images = ([2, 3] as const).map((scale) => {
          const filename = `logo-${size}@${scale}x.png`;
          fs.copyFileSync(
            path.join(projectRoot, "assets", "live-activity", filename),
            path.join(set, filename),
          );
          return { idiom: "universal", filename, scale: `${scale}x` };
        });
        fs.writeFileSync(
          path.join(set, "Contents.json"),
          JSON.stringify({ images, info }, null, 2),
        );
      }
      return dangerous;
    },
  ]);
  return {
    ...config,
    ...withXcodeProject(withFiles, (project) => {
      const phase = "Compile Widget Assets";
      const targetUuid = project.modResults.findTargetKey(widgetTarget);
      if (typeof targetUuid !== "string")
        throw new Error(
          `The ${widgetTarget} target is missing. Apply withWidgetLogo before expo-widgets.`,
        );
      project.modResults.addBuildPhase([], "PBXShellScriptBuildPhase", phase, targetUuid, {
        shellPath: "/bin/sh",
        shellScript: [
          "set -e",
          `CATALOG="\${SRCROOT}/${widgetTarget}/Assets.xcassets"`,
          'DEST="${TARGET_BUILD_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}"',
          'mkdir -p "$DEST"',
          'xcrun actool "$CATALOG" --compile "$DEST" --platform "${PLATFORM_NAME}" --minimum-deployment-target "${IPHONEOS_DEPLOYMENT_TARGET:-16.4}" --output-format human-readable-text',
        ].join("\n"),
      });
      return project;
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
      // withBackgroundModes adds "bluetooth-central" so the adapter keeps talking in the background.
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
      // No restore identifier. The "bluetooth-central" background mode comes from
      // withBackgroundModes. Android gets BLUETOOTH_SCAN (flagged neverForLocation) and
      // BLUETOOTH_CONNECT, and location for the scan only up to Android 11. The iOS string and both options are the legacy app's (app.json).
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
    [
      // The trip Live Activity (src/features/liveActivity). The widget extension and the app group
      // follow the variant, so the three variants install side by side. No push: an activity
      // starts only with the app on screen, and the app updates and ends it itself. Android stays
      // off (enableAndroid defaults to false) and package.json keeps the native code out of it.
      // A Live Activity takes no `widgets` entry.
      "expo-widgets",
      {
        bundleIdentifier: `${variant.id}.widgets`,
        groupIdentifier: `group.${variant.id}`,
        enablePushNotifications: false,
        frequentUpdates: false,
        widgets: [],
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
  ...(easOwner ? { owner: easOwner } : {}),
  ...(easProjectId ? { extra: { eas: { projectId: easProjectId } } } : {}),
} satisfies ExpoConfig;

export default withWidgetLogo(withBackgroundModes(config));
