import { placeNameOf, type Position } from "@/features/location";
import type { Stored, TripStorage } from "./storage";

/**
 * Pending trips one pass looks up, newest first, so a long backlog never spends the geocoder's
 * quota at once (services/placeNameService.ts MAX_LOOKUPS_PER_PASS).
 */
const tripsPerPass = 12;

/**
 * The cache key of a position: four decimals, about 11 m, so two trips that start on the same
 * block share one lookup (services/placeNameService.ts coordinateKey).
 */
function coordinateKey({ latitude, longitude }: Position) {
  return `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
}

/** The value of a storage call, throwing its message when it failed. */
function valueOf<T>(stored: Stored<T>) {
  if (!stored.ok) throw new Error(stored.message);
  return stored.value;
}

/**
 * The name for a position: the cached one, else the geocoder's, which is cached, null included.
 * A geocoder failure rejects and caches nothing, so it is tried again on a later pass
 * (services/placeNameService.ts resolvePlaceName).
 */
async function nameOf(storage: TripStorage, position: Position | null) {
  if (position === null) return null;
  const key = coordinateKey(position);
  const cached = valueOf(storage.cachedPlaceName(key));
  if (cached !== undefined) return cached;
  const name = await placeNameOf(position);
  valueOf(storage.cachePlaceName(key, name));
  return name;
}

/**
 * Names the start and end of up to 12 ended trips whose places are pending, from their first and
 * last located samples, and stores them. A trip with no location resolves at once with no names.
 * A trip whose lookup fails stays pending for the next pass. Resolves with how many trips it
 * stored. The trip recorder runs it when it starts and after each trip ends; it never delays the
 * end of a trip.
 */
export async function resolvePendingPlaces(storage: TripStorage) {
  let stored = 0;
  for (const trip of valueOf(storage.pendingPlaces(tripsPerPass))) {
    try {
      const start = await nameOf(storage, trip.start);
      const end = await nameOf(storage, trip.end);
      valueOf(storage.storePlaces(trip.id, start, end));
      stored += 1;
    } catch (error) {
      console.warn("Could not name a trip's places:", error);
    }
  }
  return stored;
}
