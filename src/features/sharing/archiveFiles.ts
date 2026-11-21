import { File, Paths } from "expo-file-system";
import {
  type ArchiveScope,
  type ArchiveSource,
  exportTripArchive,
  type ImportOutcome,
  importTripArchive,
} from "@/features/drive";
import { currentExchange, untilPainted } from "./exchange";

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

/**
 * A picked file as the importer reads it: synchronously, a chunk at a time from the start each
 * time it is opened, so no single native string ever holds the whole file. Measured on the
 * emulator, reading a 75 MB archive at once with `File.text()` threw Java's OutOfMemoryError.
 */
function fileSource(uri: string): ArchiveSource {
  return {
    open: () => {
      const handle = new File(uri).open();
      const size = handle.size ?? 0;
      return {
        read: (max) =>
          (handle.offset ?? size) < size ? handle.readBytesSync(max) : new Uint8Array(0),
        close: () => handle.close(),
      };
    },
  };
}

/**
 * Asks the driver for a file with the document picker and imports it as a trip archive, leaving
 * the busy state drawn while it runs. `cancelled` when they picked nothing.
 */
export async function pickAndImportTrips(): Promise<ImportOutcome | { status: "cancelled" }> {
  try {
    const uri = await currentExchange().pick();
    if (uri === null) return { status: "cancelled" };
    await untilPainted();
    return await importTripArchive(fileSource(uri));
  } catch (error) {
    return { status: "failed", message: messageOf(error, "Could not import trip data.") };
  }
}
