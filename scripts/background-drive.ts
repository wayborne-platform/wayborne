import { readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Driver } from "./scenario.ts";

/*
 * Steps the background recording scenarios share. Background behaviour needs the real background
 * location path, so these drives replay the car on the stand-in adapter at real speed while the
 * phone's own location (`location=device`) follows the commute's route through the emulator's GPS.
 */

/** The commute's route, one position per drive second (fixtures/drives/drive.ts DriveRoute). */
const route: readonly { latitude: number; longitude: number }[] = JSON.parse(
  readFileSync(path.join(import.meta.dirname, "../fixtures/drives/synthetic-commute.json"), "utf8"),
).route.positions;

/**
 * Starts the commute at real speed on the stand-in adapter with the phone's own location and no
 * posted limits, and moves the emulator's GPS fix along the route once a second from then on, as
 * the drive's playhead moves, until the drive's last second or the returned function is called. Resolves once Live shows
 * the car connected, or at once with `connected: false`, with the host time the drive started at.
 */
export async function startRouteDrive(app: Driver, { connected = true } = {}) {
  const first = route[0];
  if (first) await app.setLocation(first.latitude, first.longitude);
  const from = Date.now();
  let stopped = false;
  // A failed move is kept for `stop` to throw, so it never goes unhandled while steps run.
  const feed = (async () => {
    for (let second = 0; !stopped && second < route.length;) {
      second = Math.floor((Date.now() - from) / 1000);
      const position = route[second];
      if (position) await app.setLocation(position.latitude, position.longitude);
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(0, from + (second + 1) * 1000 - Date.now())),
      );
    }
  })().then(
    () => null,
    (error: unknown) => error,
  );
  await app.openLink(
    "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&location=device&limits=none",
  );
  if (connected) await app.waitForText("live-connection", /^Connected\./, 15_000);
  return {
    from,
    stop: async () => {
      stopped = true;
      const failure = await feed;
      if (failure !== null) throw failure;
    },
  };
}

/**
 * Turns background recording on from Live's control and dismisses the outcome, with every
 * permission it asks for already granted, so no system dialog shows.
 */
export async function turnOnFromLive(app: Driver) {
  await app.press("live-tab");
  await app.press("live-background");
  await app.answerDialog("ENABLE");
  await app.expectDialog("Background Monitoring Enabled");
  await app.answerDialog("OK");
  await app.waitForText("live-background-badge", "Background logging on");
}

/**
 * Waits until the app says the location service runs (Settings' "Location Updates: Registered"),
 * then returns to Live. The service starts after the trip opens on the first reading, and Android
 * refuses to start it once the app is in the background, so a scenario that leaves the app right
 * after a drive starts waits here first. Expects the drive connected on Live.
 */
export async function waitForBackgroundService(app: Driver) {
  await app.press("home-tab");
  await app.press("home-settings");
  await app.waitFor("settings-menu");
  await app.scrollTo("settings-background-location-updates");
  await app.waitForText(
    "settings-background-location-updates",
    "Location Updates: Registered",
    15_000,
  );
  await app.press("settings-done");
  await app.waitFor("home-screen");
  await app.press("live-tab");
  await app.waitForText("live-connection", /^Connected\./, 15_000);
}

/** One trip as storage holds it, times in epoch milliseconds. */
type StoredTrip = {
  id: string;
  startedAt: number;
  lastSampleAt: number;
  suspendedAt: number | null;
  endedAt: number | null;
};

/** The trips and sample times in a pulled copy of the trip database, oldest first. */
export function readDrive(database: string) {
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    const trips = db
      .prepare(
        "SELECT id, started_at, last_sample_at, suspended_at, ended_at FROM trip ORDER BY started_at",
      )
      .all()
      .map((row): StoredTrip => ({
        id: String(row.id),
        startedAt: Number(row.started_at),
        lastSampleAt: Number(row.last_sample_at),
        suspendedAt: row.suspended_at === null ? null : Number(row.suspended_at),
        endedAt: row.ended_at === null ? null : Number(row.ended_at),
      }));
    const samples = db
      .prepare("SELECT trip_id, at, latitude FROM sample ORDER BY at")
      .all()
      .map((row) => ({
        trip: String(row.trip_id),
        at: Number(row.at),
        located: row.latitude !== null,
      }));
    return { trips, samples };
  } finally {
    db.close();
  }
}
