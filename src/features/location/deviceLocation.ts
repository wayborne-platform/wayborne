import * as Location from "expo-location";
import type { Cancel } from "@/lib/clock";
import { isMetres, isMetresPerSecond, toPosition } from "./geo";
import type { DeliveredFix, LocationPermission, LocationProvider } from "./source";
import { valhallaLimits } from "./valhalla";

/** The system's answer as this app's permission type. */
export function permissionOf(response: Location.LocationPermissionResponse): LocationPermission {
  switch (response.status) {
    case Location.PermissionStatus.GRANTED:
      return { status: "granted" };
    case Location.PermissionStatus.UNDETERMINED:
      return { status: "undetermined" };
    case Location.PermissionStatus.DENIED:
      return { status: "denied", canAskAgain: response.canAskAgain };
  }
}

/**
 * A platform position as a fix not yet stamped on any clock, or null when its coordinates are not a
 * position. A missing or invalid speed, accuracy or heading reads as none.
 */
export function deliveredFix(coords: {
  latitude: number;
  longitude: number;
  speed?: number | null;
  accuracy?: number | null;
  heading?: number | null;
}): DeliveredFix | null {
  const position = toPosition(coords.latitude, coords.longitude);
  if (position === null) return null;
  const { speed = null, accuracy = null, heading = null } = coords;
  return {
    position,
    gpsSpeed: speed !== null && isMetresPerSecond(speed) ? speed : null,
    accuracy: accuracy !== null && isMetres(accuracy) ? accuracy : null,
    heading,
  };
}

/**
 * Placeholder names the legacy app stored for failed lookups. A geocoder answer that matches one
 * is no name at all (utils/tripPlaces.ts PLACEHOLDER_PLACE_NAMES, isResolvedPlaceName).
 */
const placeholderNames = new Set(["unknown street", "unknown road", "unknown", "mixed routes"]);

/**
 * The name a trip title uses for a geocoded address: the street, else the name (which holds the
 * road on highways), else the district, trimmed, and never a placeholder
 * (services/placeNameService.ts resolvePlaceName).
 */
function placeNameFrom(address: Location.LocationGeocodedAddress | undefined) {
  const candidate = (address?.street ?? address?.name ?? address?.district ?? "").trim();
  return candidate.length > 0 && !placeholderNames.has(candidate.toLowerCase()) ? candidate : null;
}

/**
 * The phone's own location through `expo-location`, with the legacy foreground watch settings: one
 * fix at once, then Balanced accuracy every 10 s or 10 m (App.tsx setupLocationWatching). It is
 * the only source that can also deliver in the background (see `background.ts`). Only the first
 * fix may raise Google Play services' Location Accuracy prompt, and only with `mayAskForAccuracy`:
 * measured on the emulator, expo-location shows it on every request while Android's network
 * location provider (the Location Accuracy setting) is off, whatever accuracy is asked for. Failures are logged and deliver no fixes. The geocoder is the
 * platform's, as the legacy app's is, and posted limits come from the legacy Valhalla server.
 */
export const deviceLocation: LocationProvider = {
  source: {
    supportsBackground: true,
    readPermission: async () => permissionOf(await Location.getForegroundPermissionsAsync()),
    requestPermission: async () => permissionOf(await Location.requestForegroundPermissionsAsync()),
    watch(clock, onFix, mayAskForAccuracy): Cancel {
      let active = true;
      let subscription: Location.LocationSubscription | null = null;
      const deliver = ({ coords }: Location.LocationObject) => {
        const fix = deliveredFix(coords);
        if (active && fix !== null) onFix({ ...fix, at: clock.now() });
      };
      void (async () => {
        try {
          const permission = await Location.getForegroundPermissionsAsync();
          if (!active || permission.status !== Location.PermissionStatus.GRANTED) return;
          try {
            deliver(
              await Location.getCurrentPositionAsync({
                accuracy: Location.Accuracy.Balanced,
                mayShowUserSettingsDialog: mayAskForAccuracy,
              }),
            );
          } catch (error) {
            console.warn("Could not read the current location:", error);
          }
          if (!active) return;
          const started = await Location.watchPositionAsync(
            {
              accuracy: Location.Accuracy.Balanced,
              timeInterval: 10_000,
              distanceInterval: 10,
              mayShowUserSettingsDialog: false,
            },
            deliver,
          );
          if (active) subscription = started;
          else started.remove();
        } catch (error) {
          console.warn("Could not watch location:", error);
        }
      })();
      return () => {
        active = false;
        subscription?.remove();
      };
    },
  },
  placeNames: {
    nameOf: async ({ latitude, longitude }) =>
      placeNameFrom((await Location.reverseGeocodeAsync({ latitude, longitude }))[0]),
  },
  speedLimits: valhallaLimits,
};
