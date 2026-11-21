import Constants from "expo-constants";
import { type ArchiveRefusal, archiveHeader, readTripArchive, type TripArchive } from "./archive";
import { retryTripList } from "./recorder";
import { type ArchiveScope, openTripStorage, type Stored } from "./storage";

/*
 * Taking trips out of the database as an archive and bringing archive trips back in. File access
 * and the system sheets belong to the feature that presents them; this file only turns trips into
 * archive values and archive text into trips.
 */

/**
 * Reads one trip, or every trip, as an archive written now by this app. One trip that does not
 * exist is a failure.
 */
export function exportTripArchive(scope: ArchiveScope): Stored<TripArchive> {
  const storage = openTripStorage();
  if (!storage.ok) return storage;
  const read = storage.value.archiveTrips(scope);
  if (!read.ok) return read;
  const head = archiveHeader(Constants.expoConfig?.version ?? null);
  if (scope.kind === "history")
    return { ok: true, value: { ...head, kind: "history", trips: [...read.value] } };
  const [trip] = read.value;
  return trip === undefined
    ? { ok: false, message: "This trip is no longer on this phone." }
    : { ok: true, value: { ...head, kind: "trip", trips: [trip] } };
}

/** How an import ended: trips added and kept, a refused file, or a database failure. */
export type ImportOutcome =
  | { status: "imported"; added: number; kept: number }
  | { status: "refused"; refusal: ArchiveRefusal }
  | { status: "failed"; message: string };

/**
 * Imports a trip archive's text: checks the whole file first, then adds the trips this phone does
 * not have in one transaction and scores them with the current formula and threshold. Trips the
 * phone already has are kept as they are and counted. On success Trips and Home reload.
 */
export function importTripArchive(text: string): ImportOutcome {
  const read = readTripArchive(text);
  if (!read.ok) return { status: "refused", refusal: read.refusal };
  const storage = openTripStorage();
  if (!storage.ok) return { status: "failed", message: storage.message };
  const imported = storage.value.importTrips(read.archive.trips);
  if (!imported.ok) return { status: "failed", message: imported.message };
  if (imported.value.added > 0) retryTripList();
  return { status: "imported", ...imported.value };
}
