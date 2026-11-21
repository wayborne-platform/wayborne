import Constants from "expo-constants";
import {
  type ArchiveHeader,
  type ArchiveRefusal,
  archiveHeader,
  archiveText,
  readTripArchive,
} from "./archive";
import { retryTripList } from "./recorder";
import { type ArchiveScope, openTripStorage, type Stored } from "./storage";

/*
 * Taking trips out of the database as an archive and bringing archive trips back in. File access
 * and the system sheets belong to the feature that presents them; this file only turns trips into
 * archive text and archive text into trips.
 */

/**
 * An archive being written: its header, and its JSON text in pieces. Each trip is read from the
 * database only when its piece is pulled, so memory holds one trip at a time; a database failure
 * mid-way throws from the pull.
 */
type ArchiveExport = { header: ArchiveHeader; pieces: Iterable<string> };

/**
 * Starts an archive of one trip, or of every trip oldest first, written now by this app. One trip
 * that does not exist is a failure.
 */
export function exportTripArchive(scope: ArchiveScope): Stored<ArchiveExport> {
  const storage = openTripStorage();
  if (!storage.ok) return storage;
  const found = storage.value.archiveTripIds(scope);
  if (!found.ok) return found;
  const ids = found.value;
  if (scope.kind === "trip" && ids.length === 0)
    return { ok: false, message: "This trip is no longer on this phone." };
  const read = storage.value.archiveTrip;
  function* trips() {
    for (const id of ids) {
      const trip = read(id);
      if (!trip.ok) throw new Error(trip.message);
      if (trip.value !== null) yield trip.value;
    }
  }
  const header = archiveHeader(scope.kind, Constants.expoConfig?.version ?? null);
  return { ok: true, value: { header, pieces: archiveText(header, trips()) } };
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
