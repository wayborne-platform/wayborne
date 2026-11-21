import type { Scenario } from "../scripts/scenario.ts";
import {
  expectSameRows,
  importExpecting,
  pickWithSeam,
  readTripRows,
} from "../scripts/trip-data.ts";

/**
 * The import writes in one transaction that does not yield, so nothing else can write into it,
 * and it refuses while a trip is open rather than hold the recorder off for the length of the
 * write. The synthetic commute replays at real speed, so its trip stays open for minutes. A valid
 * one-trip archive made by the dev generator is then imported: "Import failed" says to finish the
 * current trip first, the open trip keeps recording, and no imported trip, sample or score is
 * stored. Settings counts the open trip, as Trips does.
 */

/** The rows stored when the import is tried, which must not change because of it. */
const before: { rows: ReturnType<typeof readTripRows> | null } = { rows: null };

export default {
  description:
    "While a drive is recording, importing a valid archive says 'Finish the current trip before importing trips.', Trips still shows only 'Current Trip', and no imported row is stored.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A drive starts recording at real speed",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=1&clockAt=2026-11-11T10:00",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Current Trip", 15_000);
      },
    },
    {
      name: "A valid one-trip archive is ready to pick",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/generate-archive?trips=1&minutes=1&name=one.json",
        );
        await app.answerDialog("OK", 30_000);
        await pickWithSeam(app, "one.json");
        await app.scrollTo("settings-import-trips");
        await app.expectText("settings-trip-data-status", "1 trip stored.");
        before.rows = readTripRows(await app.pullDatabase("database-before"));
      },
    },
    {
      name: "Import trips is refused while the trip is open",
      run: async (app) => {
        await importExpecting(app, "Finish the current trip before importing trips.");
        await app.expectText("settings-trip-data-status", "1 trip stored.");
      },
    },
    {
      name: "Trips still shows only the current trip, and nothing was imported",
      run: async (app) => {
        await app.press("settings-done");
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Current Trip");
        await app.expectAbsent("trips-row-1");
        const after = readTripRows(await app.pullDatabase("database-after"));
        const trips = after.trip ?? [];
        if (
          trips.length !== 1 ||
          trips[0]?.ended_at !== null ||
          (after.trip_score ?? []).length !== 0
        )
          throw new Error(`Expected only the open trip: ${JSON.stringify(trips)}.`);
        if (before.rows === null) throw new Error("No database was read before the import.");
        // The open trip keeps recording, so only its own columns and samples may have grown.
        expectSameRows(
          { trip_event: before.rows.trip_event ?? [], trip_score: before.rows.trip_score ?? [] },
          { trip_event: after.trip_event ?? [], trip_score: after.trip_score ?? [] },
        );
      },
    },
  ],
} satisfies Scenario;
