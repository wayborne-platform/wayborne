import Constants from "expo-constants";
import {
  type ArchiveHeader,
  type ArchiveRefusal,
  archiveHeader,
  archivedTrips,
  archiveText,
  checkTripArchive,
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

/**
 * How an import ended: trips added and kept, a refused file, refused because a trip is open, or a
 * database failure.
 */
export type ImportOutcome =
  | { status: "imported"; added: number; kept: number }
  | { status: "refused"; refusal: ArchiveRefusal }
  | { status: "trip-open" }
  | { status: "failed"; message: string };

/**
 * A file to import, as raw bytes. Each `open` reads it again from the start; `read` returns up to
 * `max` bytes and an empty array at the end. Reads are synchronous, so the write pass can read the
 * file inside one database transaction.
 */
export type ArchiveSource = {
  open: () => { read: (max: number) => Uint8Array; close: () => void };
};

/** How much of the file is decoded at once. */
const chunkBytes = 1 << 20;

/** The file's UTF-8 text in chunks, decoded as it is read. */
function* textOf(source: ArchiveSource) {
  const reader = source.open();
  try {
    const decoder = new TextDecoder();
    for (let bytes = reader.read(chunkBytes); bytes.length > 0; bytes = reader.read(chunkBytes))
      yield decoder.decode(bytes, { stream: true });
    const rest = decoder.decode();
    if (rest !== "") yield rest;
  } finally {
    reader.close();
  }
}

/** Lets the JS thread run other work, such as drawing the busy state, before the next chunk. */
function nextTurn() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/**
 * Imports a trip archive in two passes, each holding one trip at a time. The first reads the
 * whole file and checks every rule, yielding between chunks, and writes nothing; a file that
 * breaks any rule, its last trip included, is refused. The second reads it again and writes the
 * trips this phone does not have, scored with the current formula and threshold, in one
 * transaction that does not yield, so nothing else can write into it and any failure leaves the
 * database as it was. Trips the phone already has are kept and counted. While a trip is open it
 * refuses and writes nothing, checked before the first pass and again inside the transaction. On
 * success Trips and Home reload. A failure to read the file rejects.
 */
export async function importTripArchive(source: ArchiveSource): Promise<ImportOutcome> {
  const storage = openTripStorage();
  if (!storage.ok) return { status: "failed", message: storage.message };
  const state = storage.value.loadState();
  if (!state.ok) return { status: "failed", message: state.message };
  if (state.value.status !== "idle") return { status: "trip-open" };
  const check = await checkTripArchive(textOf(source), nextTurn);
  if (!check.ok) return { status: "refused", refusal: check.refusal };
  const written = storage.value.importTrips(archivedTrips(textOf(source)));
  if (!written.ok) return { status: "failed", message: written.message };
  if (written.value.kind === "trip-open") return { status: "trip-open" };
  if (written.value.added > 0) retryTripList();
  return { status: "imported", added: written.value.added, kept: written.value.kept };
}
