import type { ActivityHost } from "./host";

/**
 * Android has no Live Activity. The location service's notification already shows a trip in
 * progress, so this host lists nothing and refuses every start; package.json keeps expo-widgets
 * and @expo/ui out of the Android build.
 */
export const nativeActivityHost: ActivityHost = {
  instances: () => [],
  start: () => null,
  update: async () => {},
  end: async () => {},
};
