import { replayDrive } from "../scripts/replay-drive.ts";
import type { Driver, Scenario } from "../scripts/scenario.ts";
import {
  exportAllTrips,
  expectSameRows,
  importExpecting,
  openTripData,
  pickWithSeam,
  readTripRows,
} from "../scripts/trip-data.ts";

/**
 * After the Wednesday 10:00 commute, files made from its own export are imported one at a time
 * through the dev exchange link, and each is refused with its own "Import failed" message: text
 * that is not JSON, an archive claiming schema version 2, a legacy app archive
 * (`wayborne-trip-data`), a legacy JSON Lines log, and an archive whose first two trips are valid
 * (copies under new ids) but whose LAST has a speed written as text. That last one proves the
 * whole file is checked before anything is written: its two valid trips are not added. The
 * stored rows afterwards equal the rows before, and Settings still reads "1 trip stored.".
 */

/** The exported archive's text and the rows stored before any import. */
const state: { text: string; rows: ReturnType<typeof readTripRows> | null } = {
  text: "",
  rows: null,
};

/** A copy of an archive trip under a new id: its own with the first digit replaced by `digit`. */
function withNewId<Trip extends { id: string }>(trip: Trip, digit: string): Trip {
  return { ...trip, id: digit + trip.id.slice(1) };
}

/** Each file, and the message its import must end in. */
const refusals = [
  {
    name: "not-json.json",
    file: () => "hello, this is not a trip archive",
    message: "This is not a Wayborne trip archive.",
  },
  {
    name: "newer-version.json",
    file: (text: string) => JSON.stringify({ ...JSON.parse(text), schemaVersion: 2 }),
    message:
      "This archive is version 2, from a newer Wayborne. Update Wayborne before importing this file.",
  },
  {
    name: "legacy-archive.json",
    file: () =>
      JSON.stringify({
        format: "wayborne-trip-data",
        schemaVersion: 1,
        kind: "history",
        exportedAt: "2026-01-02T03:04:05.000Z",
        trips: [],
        unassignedRecords: [],
        recoveredRecords: [],
      }),
    message: "This file is from the earlier Wayborne app. This version cannot import it yet.",
  },
  {
    name: "legacy-log.jsonl",
    file: () =>
      [
        '{"type":"CONNECTION_MARKER","state":"CONNECTED","timestamp":"2026-01-02T03:04:05.000Z"}',
        '{"timestamp":"2026-01-02T03:04:06.000Z","obd2Data":{"speed":12,"rpm":900,"throttle":14}}',
      ].join("\n"),
    message: "This file is from the earlier Wayborne app. This version cannot import it yet.",
  },
  {
    name: "malformed.json",
    file: (text: string) => {
      const archive: { trips: { id: string; samples: object[] }[] } = JSON.parse(text);
      const [trip] = archive.trips;
      if (trip === undefined) throw new Error("The export holds no trip.");
      const broken = withNewId(trip, "f");
      broken.samples = broken.samples.map((sample, index) =>
        index === 2 ? { ...sample, speedKmh: "fast" } : sample,
      );
      return JSON.stringify({
        ...archive,
        trips: [withNewId(trip, "d"), withNewId(trip, "e"), broken],
      });
    },
    message:
      "The archive is damaged. Trip 3, sample 3, speedKmh: Invalid input: expected number, received string.",
  },
] as const;

export default {
  description:
    "Text that is not JSON, a version 2 archive, a legacy app archive, a legacy JSON Lines log, and an archive whose last of three trips has a speed written as text are each refused with their own message, and the stored trips, samples, events and scores are unchanged.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The Wednesday 10:00 commute finishes and is exported",
      run: async (app) => {
        await replayDrive(app, "2026-11-11T10:00", 1, "route");
        await openTripData(app);
        state.text = (await exportAllTrips(app, "history-archive.json")).text;
        state.rows = readTripRows(await app.pullDatabase("database-before"));
      },
    },
    ...refusals.map((refusal) => ({
      name: `${refusal.name} is refused: "${refusal.message}"`,
      run: async (app: Driver) => {
        await app.pushText(refusal.name, refusal.file(state.text), "app-documents");
        await pickWithSeam(app, refusal.name);
        await app.scrollTo("settings-import-trips");
        await importExpecting(app, refusal.message);
        await app.expectText("settings-trip-data-status", "1 trip stored.");
      },
    })),
    {
      name: "The stored trips, samples, events and scores are unchanged",
      run: async (app) => {
        if (state.rows === null) throw new Error("No database was read before the imports.");
        expectSameRows(state.rows, readTripRows(await app.pullDatabase("database-after")));
      },
    },
  ],
} satisfies Scenario;
