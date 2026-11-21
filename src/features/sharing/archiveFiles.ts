import { File, Paths } from "expo-file-system";
import {
  type ArchiveScope,
  exportTripArchive,
  type ImportOutcome,
  importTripArchive,
} from "@/features/drive";
import { currentExchange, untilPainted } from "./exchange";

/** How an export ended. `message` is fit to show the driver. */
export type ExportResult = { ok: true } | { ok: false; message: string };

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

/**
 * Writes one trip, or every trip, as an archive file in the app's cache, named after its kind and
 * time as the legacy export did, and opens the share sheet for it with the legacy title ("Export
 * trip data" or "Export all trip data"). Resolves when the driver is back from the sheet.
 */
export async function shareTripArchive(scope: ArchiveScope): Promise<ExportResult> {
  await untilPainted();
  try {
    const archive = exportTripArchive(scope);
    if (!archive.ok) return archive;
    const { kind, exportedAt } = archive.value;
    const file = new File(
      Paths.cache,
      `wayborne-${kind}-${exportedAt.replaceAll(/[:.]/g, "-")}.json`,
    );
    await file.write(JSON.stringify(archive.value));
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
 * Asks the driver for a file with the document picker, reads it, and imports it as a trip
 * archive. `cancelled` when they picked nothing.
 */
export async function pickAndImportTrips(): Promise<ImportOutcome | { status: "cancelled" }> {
  try {
    const uri = await currentExchange().pick();
    if (uri === null) return { status: "cancelled" };
    const text = await new File(uri).text();
    await untilPainted();
    return importTripArchive(text);
  } catch (error) {
    return { status: "failed", message: messageOf(error, "Could not import trip data.") };
  }
}
