import { DatabaseSync } from "node:sqlite";
import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";
import {
  exportAllTrips,
  importExpecting,
  openTripData,
  pickWithSeam,
} from "../scripts/trip-data.ts";

/**
 * An archive may hold a trip that was still open when it was exported (`endedAt: null`). The
 * import rule: such a trip is stored ended at its last reading (`lastSampleAt`), so an import never
 * opens a trip and the recorder never resumes one. The file is the Wednesday 10:00 commute's own
 * export, made open, moved a day earlier and given a new id. After the import Trips shows two
 * completed trips, the imported one titled from its places and 4 minutes long (not "Current
 * Trip"). A Thursday 10:00 drive then starts and ends a third trip of its own, and the imported
 * trip's row is untouched.
 */

const day = 86_400_000;

/** The exported text, the imported trip's id and its last reading. */
const state = { text: "", id: "", lastSampleAt: 0 };

/** The trips table as stored: id, start, last reading and end. */
function readTrips(database: string) {
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    return db
      .prepare(
        `SELECT id, started_at, last_sample_at, ended_at,
           (SELECT COUNT(*) FROM sample WHERE trip_id = trip.id) AS samples
         FROM trip ORDER BY started_at`,
      )
      .all()
      .map((row) => ({
        id: String(row.id),
        startedAt: Number(row.started_at),
        lastSampleAt: Number(row.last_sample_at),
        endedAt: row.ended_at === null ? null : Number(row.ended_at),
        samples: Number(row.samples),
      }));
  } finally {
    db.close();
  }
}

/** The exported trip, open, a day earlier and under a new id, as a history archive. */
function openCopy(text: string) {
  type Trip = {
    id: string;
    startedAt: number;
    lastSampleAt: number;
    endedAt: number | null;
    samples: { at: number; position: { fixAt: number | null } | null }[];
    events: { at: number }[];
  };
  const archive: { trips: Trip[] } = JSON.parse(text);
  const [trip] = archive.trips;
  if (trip === undefined) throw new Error("The export holds no trip.");
  const copy: Trip = {
    ...trip,
    // A first digit the original does not have, so the copy never shares its id.
    id: `${trip.id.startsWith("a") ? "b" : "a"}${trip.id.slice(1)}`,
    startedAt: trip.startedAt - day,
    lastSampleAt: trip.lastSampleAt - day,
    endedAt: null,
    samples: trip.samples.map((sample) => ({
      ...sample,
      at: sample.at - day,
      position: sample.position && {
        ...sample.position,
        fixAt: sample.position.fixAt === null ? null : sample.position.fixAt - day,
      },
    })),
    events: trip.events.map((event) => ({ ...event, at: event.at - day })),
  };
  state.id = copy.id;
  state.lastSampleAt = copy.lastSampleAt;
  return JSON.stringify({ ...archive, trips: [copy] });
}

export default {
  description:
    "An archive trip with no end, a day before the Wednesday commute, imports as a completed trip ended at its last reading ('1 trip added. 0 existing trips kept.', 2 completed trips, 'Nov 10 · 4 min · 2.7 mi'), and the next drive starts and ends a third trip of its own.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The Wednesday 10:00 commute finishes and is exported",
      run: async (app) => {
        await replayDrive(app, "2026-11-11T10:00", 1, "route");
        await openTripData(app);
        state.text = (await exportAllTrips(app, "history-archive.json")).text;
      },
    },
    {
      name: "An open copy of the trip a day earlier is imported",
      run: async (app) => {
        await app.pushText("open-trip.json", openCopy(state.text), "app-documents");
        await pickWithSeam(app, "open-trip.json");
        await app.scrollTo("settings-import-trips");
        await importExpecting(app, "1 trip added. 0 existing trips kept.");
      },
    },
    {
      name: "Trips shows it as a completed trip, not the current one",
      run: async (app) => {
        await app.press("settings-done");
        await app.press("trips-tab");
        await app.waitForText("trips-subtitle", "2 completed trips", 10_000);
        await app.expectText("trips-row-1-title", "Maple Street → Harbor Road");
        await app.expectText("trips-row-1-facts", /^Nov 10(, 2026)? · 4 min · 2\.7 mi$/);
        await app.expectText("trips-row-0-facts", /^Nov 11(, 2026)? · 4 min · 2\.7 mi$/);
      },
    },
    {
      name: "It is stored ended at its last reading and no trip is open",
      run: async (app) => {
        const trips = readTrips(await app.pullDatabase("database-imported"));
        const imported = trips.find((trip) => trip.id === state.id);
        if (imported?.endedAt !== state.lastSampleAt || trips.some((trip) => trip.endedAt === null))
          throw new Error(`Unexpected trips: ${JSON.stringify(trips)}.`);
      },
    },
    {
      name: "A Thursday 10:00 drive starts and ends a third trip of its own",
      run: async (app) => {
        await replayDrive(app, "2026-11-12T10:00", 3, "route");
        const trips = readTrips(await app.pullDatabase("database-after-drive"));
        const newest = trips.at(-1);
        const imported = trips.find((trip) => trip.id === state.id);
        if (
          trips.length !== 3 ||
          new Set(trips.map((trip) => trip.id)).size !== 3 ||
          newest === undefined ||
          newest.id === state.id ||
          newest.endedAt === null ||
          imported?.endedAt !== state.lastSampleAt ||
          imported.samples !== 203
        )
          throw new Error(`Unexpected trips: ${JSON.stringify(trips)}.`);
      },
    },
  ],
} satisfies Scenario;
