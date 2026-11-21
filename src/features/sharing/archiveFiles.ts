import { File, Paths } from "expo-file-system";
import {
  type ArchiveScope,
  exportTripArchive,
  type ImportOutcome,
  importTripArchive,
} from "@/features/drive";
import { currentExchange, untilPainted } from "./exchange";

/**
 * How much of a file crosses from native code at once. A whole history as one native string
 * fails: measured on the emulator, reading a 75 MB archive with `File.text()` threw Java's
 * OutOfMemoryError (a 134 MB allocation on a 192 MB heap).
 */
const chunkBytes = 1 << 20;

/** How an export ended. `message` is fit to show the driver. */
type ExportResult = { ok: true } | { ok: false; message: string };

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

/**
 * Writes one trip, or every trip, as an archive file in the app's cache, named after its kind and
 * time as the legacy export did, and opens the share sheet for it with the legacy title ("Export
 * trip data" or "Export all trip data"). The file is written a trip at a time, so a long history
 * never sits in memory whole. Resolves when the driver is back from the sheet.
 */
export async function shareTripArchive(scope: ArchiveScope): Promise<ExportResult> {
  await untilPainted();
  try {
    const archive = exportTripArchive(scope);
    if (!archive.ok) return archive;
    const { kind, exportedAt } = archive.value.header;
    const file = new File(
      Paths.cache,
      `wayborne-${kind}-${exportedAt.replaceAll(/[:.]/g, "-")}.json`,
    );
    let append = false;
    for (const piece of archive.value.pieces) {
      await file.write(piece, { append });
      append = true;
    }
    await currentExchange().share(file.uri, {
      dialogTitle: kind === "trip" ? "Export trip data" : "Export all trip data",
      mimeType: "application/json",
      UTI: "public.json",
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: messageOf(error, "The trip data could not be exported.") };
  }
}

/** A file's UTF-8 text, read a chunk at a time so no single native string holds all of it. */
async function readText(uri: string) {
  const handle = new File(uri).open();
  try {
    const decoder = new TextDecoder();
    const pieces: string[] = [];
    const size = handle.size ?? 0;
    while ((handle.offset ?? size) < size)
      pieces.push(decoder.decode(await handle.readBytes(chunkBytes), { stream: true }));
    pieces.push(decoder.decode());
    return pieces.join("");
  } finally {
    handle.close();
  }
}

/**
 * Asks the driver for a file with the document picker, reads it, and imports it as a trip
 * archive. `cancelled` when they picked nothing.
 */
export async function pickAndImportTrips(): Promise<ImportOutcome | { status: "cancelled" }> {
  try {
    const uri = await currentExchange().pick();
    if (uri === null) return { status: "cancelled" };
    const text = await readText(uri);
    await untilPainted();
    return importTripArchive(text);
  } catch (error) {
    return { status: "failed", message: messageOf(error, "Could not import trip data.") };
  }
}
