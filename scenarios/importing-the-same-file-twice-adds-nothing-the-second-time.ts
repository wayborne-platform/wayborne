import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";
import {
  exportAllTrips,
  importExpecting,
  openTripData,
  pickWithSeam,
} from "../scripts/trip-data.ts";

/**
 * The Wednesday 10:00 commute is exported from Settings, the app's data is cleared, and the
 * archive goes into the app's documents folder, where the dev exchange link points the picker
 * (the real picker is covered by the round-trip scenario). The first import adds the trip. The
 * second finds a local trip with the same id, keeps it, and adds nothing, and says so with the
 * singular "trip" in both counts.
 */

/** The exported archive's text, carried from the export step to the import steps. */
const exported = { text: "" };

export default {
  description:
    "An exported trip imported into a cleared app says '1 trip added. 0 existing trips kept.'; importing the same file again says '0 trips added. 1 existing trip kept.' and Trips still lists 1 trip.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The Wednesday 10:00 commute finishes and is exported",
      run: async (app) => {
        await replayDrive(app, "2026-11-11T10:00", 1, "route");
        await openTripData(app);
        exported.text = (await exportAllTrips(app, "history-archive.json")).text;
      },
    },
    {
      name: "The app's data is cleared and the archive is put where the picker answers from",
      run: async (app) => {
        await app.clearAppData("home-screen");
        await app.pushText("same-twice.json", exported.text, "app-documents");
        await pickWithSeam(app, "same-twice.json");
        await app.scrollTo("settings-import-trips");
        await app.expectText("settings-trip-data-status", "0 trips stored.");
      },
    },
    {
      name: "The first import adds the trip",
      run: async (app) => {
        await importExpecting(app, "1 trip added. 0 existing trips kept.");
        await app.waitForText("settings-trip-data-status", "1 trip stored.", 10_000);
      },
    },
    {
      name: "The second import adds nothing and says the existing trip was kept",
      run: async (app) => {
        await importExpecting(app, "0 trips added. 1 existing trip kept.");
        await app.expectText("settings-trip-data-status", "1 trip stored.");
      },
    },
    {
      name: "Trips lists the one trip",
      run: async (app) => {
        await app.press("settings-done");
        await app.press("trips-tab");
        await app.waitForText("trips-subtitle", "1 completed trip", 10_000);
        await app.expectText("trips-row-0-title", "Maple Street → Harbor Road");
        await app.expectText("trips-row-0-score", "91");
        await app.expectAbsent("trips-row-1");
      },
    },
  ],
} satisfies Scenario;
