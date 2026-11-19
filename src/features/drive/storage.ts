import { openDatabaseSync, type SQLiteDatabase } from "expo-sqlite";
import { z } from "zod";
import { type ClockTime, isClockTime } from "@/lib/clock";
import { isTripId, type Sample, type TripId, type TripState, type TripWrite } from "./lifecycle";

/*
 * The one owner of the on-device database. Nothing else in the app writes SQL. Every call is
 * synchronous on the JS thread, so a decision's writes commit as one transaction that no other
 * statement can interleave with. WAL keeps each commit durable when the process is killed.
 */

/**
 * Schema migrations in order. The database's `PRAGMA user_version` counts how many have run.
 * Append to this list; never edit a migration that has shipped.
 */
const migrations = [
  `CREATE TABLE trip (
    id TEXT PRIMARY KEY NOT NULL,
    adapter TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    last_sample_at INTEGER NOT NULL,
    last_moved_at INTEGER,
    suspended_at INTEGER,
    ended_at INTEGER,
    CHECK (ended_at IS NULL OR suspended_at IS NULL)
  ) STRICT;
  CREATE UNIQUE INDEX trip_one_open ON trip (ended_at IS NULL) WHERE ended_at IS NULL;
  CREATE INDEX trip_started_at ON trip (started_at);
  CREATE TABLE sample (
    trip_id TEXT NOT NULL REFERENCES trip (id),
    seq INTEGER NOT NULL,
    at INTEGER NOT NULL,
    speed_kmh INTEGER NOT NULL,
    rpm REAL NOT NULL,
    throttle_percent REAL NOT NULL,
    PRIMARY KEY (trip_id, seq)
  ) STRICT, WITHOUT ROWID;`,
] as const;

/** A trip in the list, newest first. An open trip has not ended, so its last reading bounds it. */
export type TripSummary = {
  id: TripId;
  adapter: string;
  startedAt: ClockTime;
} & ({ status: "open"; lastSampleAt: ClockTime } | { status: "ended"; endedAt: ClockTime });

/** The newest trips, at most `limit`, and how many exist. */
export type TripPage = { trips: readonly TripSummary[]; total: number };

/** The outcome of a storage call. `message` is what went wrong, fit to show the driver. */
export type Stored<T> = { ok: true; value: T } | { ok: false; message: string };

const clockTime = z.custom<ClockTime>((value) => typeof value === "number" && isClockTime(value));
const tripId = z.custom<TripId>((value) => typeof value === "string" && isTripId(value));

const versionRow = z.object({ user_version: z.number().int().nonnegative() });
const idRow = z.object({ id: tripId });
const countRow = z.object({ total: z.number().int().nonnegative() });

/** The open trip's row joined with its newest sample's speed, parsed into the lifecycle state. */
const openTripRow = z
  .object({
    id: tripId,
    adapter: z.string(),
    started_at: clockTime,
    last_sample_at: clockTime,
    last_moved_at: clockTime.nullable(),
    suspended_at: clockTime.nullable(),
    last_speed_kmh: z.number().int().nullable(),
  })
  .transform((row): TripState => {
    const trip = {
      id: row.id,
      adapter: row.adapter,
      startedAt: row.started_at,
      lastSampleAt: row.last_sample_at,
      lastMovedAt: row.last_moved_at,
      stopped: row.last_speed_kmh === 0,
    };
    return row.suspended_at === null
      ? { status: "recording", trip }
      : { status: "suspended", trip, suspendedAt: row.suspended_at };
  });

const summaryRow = z
  .object({
    id: tripId,
    adapter: z.string(),
    started_at: clockTime,
    last_sample_at: clockTime,
    ended_at: clockTime.nullable(),
  })
  .transform((row): TripSummary =>
    row.ended_at === null
      ? {
          id: row.id,
          adapter: row.adapter,
          startedAt: row.started_at,
          status: "open",
          lastSampleAt: row.last_sample_at,
        }
      : {
          id: row.id,
          adapter: row.adapter,
          startedAt: row.started_at,
          status: "ended",
          endedAt: row.ended_at,
        },
  );

/** Runs one storage call, turning any SQLite or parse failure into a message. */
function attempt<T>(action: () => T): Stored<T> {
  try {
    return { ok: true, value: action() };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

/** Brings the schema up to date, one transaction per migration. Refuses a database from a newer app. */
function migrate(db: SQLiteDatabase) {
  const { user_version: version } = versionRow.parse(db.getFirstSync("PRAGMA user_version"));
  if (version > migrations.length)
    throw new Error(
      `The trip database is version ${version}, newer than this app (${migrations.length}).`,
    );
  migrations.slice(version).forEach((migration, index) =>
    db.withTransactionSync(() => {
      db.execSync(migration);
      db.execSync(`PRAGMA user_version = ${version + index + 1}`);
    }),
  );
}

/** Applies one write. Called inside the transaction of `apply`. */
function write(db: SQLiteDatabase, change: TripWrite) {
  switch (change.kind) {
    case "start": {
      const { trip, sample } = change;
      db.runSync(
        "INSERT INTO trip (id, adapter, started_at, last_sample_at, last_moved_at) VALUES (?, ?, ?, ?, ?)",
        trip.id,
        trip.adapter,
        trip.startedAt,
        trip.lastSampleAt,
        trip.lastMovedAt,
      );
      insertSample(db, trip.id, sample);
      return;
    }
    case "record":
      db.runSync(
        "UPDATE trip SET last_sample_at = ?, last_moved_at = ? WHERE id = ? AND ended_at IS NULL",
        change.trip.lastSampleAt,
        change.trip.lastMovedAt,
        change.trip.id,
      );
      if (change.sample) insertSample(db, change.trip.id, change.sample);
      return;
    case "suspend":
      db.runSync("UPDATE trip SET suspended_at = ? WHERE id = ?", change.at, change.id);
      return;
    case "resume":
      db.runSync("UPDATE trip SET suspended_at = NULL WHERE id = ?", change.id);
      return;
    case "end":
      db.runSync(
        "UPDATE trip SET ended_at = ?, suspended_at = NULL WHERE id = ?",
        change.at,
        change.id,
      );
      return;
  }
}

/** Appends a sample as its trip's next sequence number. */
function insertSample(db: SQLiteDatabase, id: TripId, sample: Sample) {
  db.runSync(
    `INSERT INTO sample (trip_id, seq, at, speed_kmh, rpm, throttle_percent)
     VALUES (?, (SELECT COALESCE(MAX(seq), -1) + 1 FROM sample WHERE trip_id = ?), ?, ?, ?, ?)`,
    id,
    id,
    sample.at,
    sample.speedKmh,
    sample.rpm,
    sample.throttlePercent,
  );
}

/**
 * Opens the trip database, migrating it first. The recorder calls this once at start and is the
 * only caller. The methods are the whole interface to trips on the device.
 */
export function openTripStorage(): Stored<{
  /** Mints a new trip id from SQLite's random source. */
  mintTripId: () => TripId;
  /** The persisted trip state: the one open trip, recording or suspended, or idle. */
  loadState: () => Stored<TripState>;
  /** Applies a decision's writes in order, as one transaction: all of them or none. */
  apply: (writes: readonly TripWrite[]) => Stored<null>;
  /** The newest `limit` trips by start time, and the total count. */
  listTrips: (limit: number) => Stored<TripPage>;
}> {
  return attempt(() => {
    const db = openDatabaseSync("wayborne.db");
    db.execSync("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    migrate(db);
    return {
      mintTripId: () => idRow.parse(db.getFirstSync("SELECT lower(hex(randomblob(16))) AS id")).id,
      loadState: () =>
        attempt(() => {
          const row = db.getFirstSync(
            `SELECT id, adapter, started_at, last_sample_at, last_moved_at, suspended_at,
               (SELECT speed_kmh FROM sample WHERE trip_id = trip.id ORDER BY seq DESC LIMIT 1)
                 AS last_speed_kmh
             FROM trip WHERE ended_at IS NULL`,
          );
          return row === null ? { status: "idle" } : openTripRow.parse(row);
        }),
      apply: (writes) =>
        attempt(() => {
          if (writes.length > 0)
            db.withTransactionSync(() => writes.forEach((change) => write(db, change)));
          return null;
        }),
      listTrips: (limit) =>
        attempt(() => ({
          trips: z
            .array(summaryRow)
            .parse(
              db.getAllSync(
                "SELECT id, adapter, started_at, last_sample_at, ended_at FROM trip ORDER BY started_at DESC LIMIT ?",
                limit,
              ),
            ),
          total: countRow.parse(db.getFirstSync("SELECT COUNT(*) AS total FROM trip")).total,
        })),
    };
  });
}
