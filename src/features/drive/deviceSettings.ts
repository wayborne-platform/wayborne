import { defaultSpeedingThreshold, type Mph } from "@/features/score";
import { retryTripList } from "./recorder";
import { openTripStorage, type Stored } from "./storage";

/*
 * What the settings feature needs of the database, which this feature owns: the speeding
 * threshold trips are scored at, and plain text rows for every other device setting.
 */

/** The threshold trips are scored at: the stored one, or the default when storage did not open. */
export function scoringThreshold(): Mph {
  const storage = openTripStorage();
  return storage.ok ? storage.value.speedingThreshold() : defaultSpeedingThreshold;
}

/**
 * Stores a new speeding threshold and rescores every ended trip at it in one transaction, then
 * reloads the list, so Trips, Home and the open trip's score so far show the new numbers.
 */
export function changeScoringThreshold(threshold: Mph): Stored<null> {
  const storage = openTripStorage();
  if (!storage.ok) return storage;
  const changed = storage.value.changeSpeedingThreshold(threshold);
  if (changed.ok) retryTripList();
  return changed;
}

/** A device setting's stored text, or null when it was never set. */
export function readDeviceSetting(key: string): Stored<string | null> {
  const storage = openTripStorage();
  return storage.ok ? storage.value.readSetting(key) : storage;
}

/** Stores a device setting's text. */
export function writeDeviceSetting(key: string, value: string): Stored<null> {
  const storage = openTripStorage();
  return storage.ok ? storage.value.writeSetting(key, value) : storage;
}

/** Deletes a device setting, so it reads as never set. */
export function removeDeviceSetting(key: string): Stored<null> {
  const storage = openTripStorage();
  return storage.ok ? storage.value.removeSetting(key) : storage;
}
