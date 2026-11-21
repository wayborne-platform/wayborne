import { replayDrive } from "../scripts/replay-drive.ts";
import type { Driver, Scenario } from "../scripts/scenario.ts";
import {
  exportAllTrips,
  expectSameRows,
  expectSameTexts,
  openTripData,
  readTexts,
  readTripRows,
} from "../scripts/trip-data.ts";

/**
 * Two drives of the synthetic commute with its route and posted limits: Wednesday 11 November
 * 2026 at 10:00 with no motion or lifecycle (score 91, 9 safety events), and Monday 16 November
 * at 08:00 with the drive's motion and the `left-while-moving` script, so the trip has unsafe
 * turns and phone events. "Export all trips" in Settings goes through the real share sheet, the
 * archive goes to the device's Download folder, the app's data is cleared, and "Import trips"
 * goes through the real document picker. Trips, both trip screens and Home then read exactly as
 * before, and the trip, sample, event and score rows match the database from before the export,
 * except `trip.last_moved_at`, recorder bookkeeping the archive does not carry, which an imported
 * trip stores as null. The scores were computed again on import, so equal score rows show the
 * formula rebuilt the same numbers.
 */

/** What the screens showed, and the rows stored, before the export. */
const before: { texts: Record<string, string>; rows: ReturnType<typeof readTripRows> | null } = {
  texts: {},
  rows: null,
};
/** The archive's file name in the Download folder, unique per run so the picker never shows an old one. */
const fileName = `wayborne-round-trip-${Date.now()}.json`;

/** Reads Trips, both trip screens and Home, as a driver sees them. */
async function readScreens(app: Driver) {
  await app.press("trips-tab");
  await app.waitForText("trips-subtitle", "2 completed trips", 15_000);
  const rows = ["trips-subtitle"];
  for (const row of ["trips-row-0", "trips-row-1"])
    rows.push(row, `${row}-title`, `${row}-score`, `${row}-facts`, `${row}-events`);
  const texts = await readTexts(app, rows);
  for (const row of [0, 1]) {
    await app.press(`trips-row-${row}`);
    await app.waitFor("trip-title");
    const screen = await readTexts(app, [
      "trip-title",
      "trip-when",
      "trip-score-dial",
      "trip-quick-stats-duration",
      "trip-quick-stats-distance",
      "trip-quick-stats-events",
      "trip-factor-speed",
      "trip-factor-smoothDriving",
      "trip-factor-braking",
      "trip-factor-awareness",
    ]);
    for (const [id, text] of Object.entries(screen)) texts[`row ${row} ${id}`] = text;
    await app.press("trip-close");
    await app.waitFor("trips-screen");
  }
  await app.press("home-tab");
  await app.waitFor("home-score-dial");
  Object.assign(
    texts,
    await readTexts(app, [
      "home-score-dial",
      "home-score-summary",
      "home-metric-speed",
      "home-metric-smoothDriving",
      "home-metric-braking",
      "home-metric-awareness",
    ]),
  );
  await app.scrollTo("home-recent-trip-1");
  Object.assign(
    texts,
    await readTexts(app, [
      "home-recent-trip-0-title",
      "home-recent-trip-0-facts",
      "home-recent-trip-0-events",
      "home-recent-trip-1-title",
      "home-recent-trip-1-facts",
      "home-recent-trip-1-events",
    ]),
  );
  return texts;
}

export default {
  description:
    "Two drives (Wednesday 10:00, and Monday 08:00 with turns and phone events) are exported from Settings through the real share sheet, the app's data is cleared, and the file is imported through the real document picker: 'Import complete' says '2 trips added. 0 existing trips kept.', and Trips, both trip screens and Home read exactly as before, with the same stored rows.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The Wednesday 10:00 commute finishes",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "route"),
    },
    {
      name: "The Monday 08:00 commute with turns and phone events finishes",
      run: (app) =>
        replayDrive(app, "2026-11-16T08:00", 2, "route", "&motion=drive&phone=left-while-moving"),
    },
    {
      name: "Trips, both trip screens and Home are read, and the database is pulled",
      run: async (app) => {
        before.texts = await readScreens(app);
        if (before.texts["trips-row-1-score"] !== "91")
          throw new Error(`The Wednesday trip should score 91: ${JSON.stringify(before.texts)}.`);
        if (before.texts["trips-row-0-events"] === "No safety events")
          throw new Error("The Monday trip should have events.");
        before.rows = readTripRows(await app.pullDatabase("database-before"));
        if ((before.rows.trip_event ?? []).length === 0)
          throw new Error("The Monday trip stored no turn or phone event.");
      },
    },
    {
      name: "Export all trips writes a history of both trips through the share sheet",
      run: async (app) => {
        await openTripData(app);
        await app.expectText("settings-trip-data-status", "2 trips stored.");
        const { text, archive } = await exportAllTrips(app, "history-archive.json");
        if (archive.kind !== "history" || archive.trips.length !== 2)
          throw new Error(
            `Expected a history of 2 trips, got ${archive.kind} of ${archive.trips.length}.`,
          );
        await app.pushText(fileName, text, "downloads");
      },
    },
    {
      name: "Clearing the app's data leaves no trips",
      run: async (app) => {
        await app.clearAppData("home-screen");
        await app.press("trips-tab");
        await app.waitFor("trips-empty", 15_000);
      },
    },
    {
      name: "Import trips through the real document picker adds both trips",
      run: async (app) => {
        await openTripData(app);
        await app.expectText("settings-trip-data-status", "0 trips stored.");
        await app.press("settings-import-trips");
        await app.pickFile(fileName, 20_000);
        await app.expectDialog("2 trips added. 0 existing trips kept.", 60_000);
        await app.answerDialog("OK");
        await app.waitForText("settings-trip-data-status", "2 trips stored.", 10_000);
        await app.press("settings-done");
      },
    },
    {
      name: "Trips, both trip screens and Home read exactly as before",
      run: async (app) => expectSameTexts(before.texts, await readScreens(app)),
    },
    {
      name: "The stored trips, samples, events and scores match the database from before",
      run: async (app) => {
        if (before.rows === null) throw new Error("No database was read before the export.");
        const after = readTripRows(await app.pullDatabase("database-after"));
        expectSameRows(before.rows, after, ["trip.last_moved_at"]);
      },
    },
  ],
} satisfies Scenario;
