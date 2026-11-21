import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";
import { readNewArchive } from "../scripts/trip-data.ts";

/**
 * The synthetic commute at 40x on Wednesday 11 November 2026 at 10:00 with its route and posted
 * limits records 203 samples, all but the first located (the location watch starts with the
 * trip, so the first reading has no fix yet), and no turn or phone event (the replay has no
 * motion or lifecycle). "Export data" on its trip screen writes `wayborne-trip-<time>.json` to the
 * app's cache and opens the real Android share sheet, which reads "Sharing 1 file" (Android shows
 * no dialog title there). The file read back with adb is a version 1 `wayborne-trips` archive of
 * kind `trip` with that one trip, ended, its place names, and all 203 samples.
 */
export default {
  description:
    "After the 10:00 commute, 'Export data' on its trip screen opens the system share sheet ('Sharing 1 file') and writes a 'wayborne-trips' version 1 archive of kind 'trip' holding 1 trip with 203 samples (202 located), 0 events and its place names.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The 10:00 commute finishes",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "route"),
    },
    {
      name: "Export data on the trip screen opens the share sheet",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.waitFor("trip-export");
        await app.expectText("trip-export-label", "Export data");
        await app.press("trip-export");
        await app.waitForLabel("Sharing 1 file", 30_000);
      },
    },
    {
      name: "Back closes the sheet and the button reads Export data again",
      run: async (app) => {
        await app.back();
        await app.waitForText("trip-export-label", "Export data", 10_000);
        await app.expectVisible("trip-score-dial");
      },
    },
    {
      name: "The written file is a version 1 trip archive with the trip's 203 samples",
      run: async (app) => {
        const { archive } = await readNewArchive(app, [], "trip", "trip-archive.json");
        const [trip, ...others] = archive.trips;
        const facts = `format ${archive.format}, version ${archive.schemaVersion}, kind ${archive.kind}, app ${archive.appVersion}, ${archive.trips.length} trip(s), ${trip?.samples.length} samples (${trip?.samples.filter((sample) => sample.position !== null).length} located), ${trip?.events.length} events, places ${JSON.stringify(trip?.places)}, ended ${trip?.endedAt}`;
        if (
          archive.format !== "wayborne-trips" ||
          archive.schemaVersion !== 1 ||
          archive.kind !== "trip" ||
          archive.appVersion !== "0.1.0" ||
          trip === undefined ||
          others.length > 0 ||
          trip.samples.length !== 203 ||
          trip.samples.filter((sample) => sample.position !== null).length !== 202 ||
          trip.events.length !== 0 ||
          trip.places?.start !== "Maple Street" ||
          trip.places.end !== "Harbor Road" ||
          trip.endedAt === null
        )
          throw new Error(`Unexpected archive: ${facts}.`);
      },
    },
  ],
} satisfies Scenario;
