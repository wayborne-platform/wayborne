import { openDatabaseSync, type SQLiteDatabase } from "expo-sqlite";
import { z } from "zod";
import { speedInMph } from "@/features/adapter";
import {
  type Band,
  bandOf,
  defaultSpeedingThreshold,
  isScore,
  type Score,
  type ScoringInput,
  type StoredTripFacts,
  scoreFormulaVersion,
  scoreTrip,
  storedFactsOf,
  type TripScore,
  toMph,
} from "@/features/score";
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
  // The phone's UTC offset when a trip started, so its time-of-day score never follows a later
  // timezone change. Trips from before this migration have none. Each ended trip's score, with
  // the formula version and speeding threshold it was computed under; a null score is a trip
  // with nothing to score.
  `ALTER TABLE trip ADD COLUMN utc_offset_minutes INTEGER;
  CREATE TABLE trip_score (
    trip_id TEXT PRIMARY KEY NOT NULL REFERENCES trip (id),
    formula_version INTEGER NOT NULL,
    speeding_threshold_mph REAL NOT NULL,
    score INTEGER CHECK (score BETWEEN 1 AND 100),
    event_count INTEGER CHECK (event_count >= 0),
    CHECK ((score IS NULL) = (event_count IS NULL))
  ) STRICT;`,
  // What Home's rolling score and habit trend read of each ended trip, so they never read
  // samples: the six sub-scores, the speeding time and phone pickups the summary line can cite,
  // and each habit's outcome (null when the trip could not judge it). The old rows are dropped,
  // not copied: opening the database rescores every ended trip that has no row.
  `DROP TABLE trip_score;
  CREATE TABLE trip_score (
    trip_id TEXT PRIMARY KEY NOT NULL REFERENCES trip (id),
    formula_version INTEGER NOT NULL,
    speeding_threshold_mph REAL NOT NULL,
    score INTEGER CHECK (score BETWEEN 1 AND 100),
    event_count INTEGER CHECK (event_count >= 0),
    speed_control INTEGER CHECK (speed_control BETWEEN 1 AND 100),
    acceleration INTEGER CHECK (acceleration BETWEEN 1 AND 100),
    braking INTEGER CHECK (braking BETWEEN 1 AND 100),
    high_speed INTEGER CHECK (high_speed BETWEEN 1 AND 100),
    time_of_day INTEGER CHECK (time_of_day BETWEEN 1 AND 100),
    distraction INTEGER CHECK (distraction BETWEEN 1 AND 100),
    speeding_seconds REAL CHECK (speeding_seconds >= 0),
    phone_pickups INTEGER CHECK (phone_pickups >= 0),
    habit_speed TEXT CHECK (habit_speed IN ('good', 'dangerous')),
    habit_acceleration TEXT CHECK (habit_acceleration IN ('good', 'dangerous')),
    habit_braking TEXT CHECK (habit_braking IN ('good', 'dangerous')),
    habit_focus TEXT CHECK (habit_focus IN ('good', 'dangerous')),
    CHECK ((score IS NULL) = (event_count IS NULL)
      AND (score IS NULL) = (speed_control IS NULL)
      AND (score IS NULL) = (acceleration IS NULL)
      AND (score IS NULL) = (braking IS NULL)
      AND (score IS NULL) = (high_speed IS NULL)
      AND (score IS NULL) = (time_of_day IS NULL)
      AND (score IS NULL) = (distraction IS NULL)
      AND (score IS NULL) = (speeding_seconds IS NULL)
      AND (score IS NULL) = (phone_pickups IS NULL))
  ) STRICT;`,
] as const;

/** What the Trips list shows of a trip's score: the chip, its band, and the events line. */
type ListedScore =
  | { kind: "unscored" }
  | { kind: "scored"; score: Score; band: Band; eventCount: number };

/**
 * A trip in the list, newest first. An open trip has not ended, so its last reading bounds it.
 * An ended trip's score is the stored one; an open trip's is computed from its samples so far,
 * as the legacy list does.
 */
export type TripSummary = {
  id: TripId;
  adapter: string;
  startedAt: ClockTime;
  score: ListedScore;
} & ({ status: "open"; lastSampleAt: ClockTime } | { status: "ended"; endedAt: ClockTime });

/** The newest trips, at most `limit`, and how many exist. */
type TripPage = { trips: readonly TripSummary[]; total: number };

/** One trip with what its score is computed from. */
type StoredTrip = { summary: TripSummary; input: ScoringInput };

/** The outcome of a storage call. `message` is what went wrong, fit to show the driver. */
export type Stored<T> = { ok: true; value: T } | { ok: false; message: string };

const clockTime = z.custom<ClockTime>((value) => typeof value === "number" && isClockTime(value));
const tripId = z.custom<TripId>((value) => typeof value === "string" && isTripId(value));
const score = z.custom<Score>((value) => typeof value === "number" && isScore(value));

const versionRow = z.object({ user_version: z.number().int().nonnegative() });
const idRow = z.object({ id: tripId });
const countRow = z.object({ total: z.number().int().nonnegative() });
const sampleRow = z.object({ at: clockTime, speed_kmh: z.number().int().nonnegative() });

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

/** A trip row with its current stored score, if any. `scored_by` is null when none is current. */
const tripRow = z.object({
  id: tripId,
  adapter: z.string(),
  started_at: clockTime,
  last_sample_at: clockTime,
  ended_at: clockTime.nullable(),
  utc_offset_minutes: z.number().int().nullable(),
  scored_by: z.number().int().nullable(),
  score: score.nullable(),
  event_count: z.number().int().nonnegative().nullable(),
});
type TripRow = z.infer<typeof tripRow>;

const habitOutcome = z.enum(["good", "dangerous"]).nullable();

/** An ended trip's stored facts under the current formula, parsed for the rolling score. */
const factsRow = z
  .object({
    started_at: clockTime,
    score,
    speed_control: score,
    acceleration: score,
    braking: score,
    high_speed: score,
    time_of_day: score,
    distraction: score,
    speeding_seconds: z.number().nonnegative(),
    phone_pickups: z.number().int().nonnegative(),
    habit_speed: habitOutcome,
    habit_acceleration: habitOutcome,
    habit_braking: habitOutcome,
    habit_focus: habitOutcome,
  })
  .transform((row): StoredTripFacts => ({
    startedAt: row.started_at,
    score: row.score,
    subScores: {
      speedControl: row.speed_control,
      acceleration: row.acceleration,
      braking: row.braking,
      highSpeed: row.high_speed,
      timeOfDay: row.time_of_day,
      distraction: row.distraction,
    },
    speedingSeconds: row.speeding_seconds,
    phonePickups: row.phone_pickups,
    habits: {
      speed: row.habit_speed,
      acceleration: row.habit_acceleration,
      braking: row.habit_braking,
      focus: row.habit_focus,
    },
  }));

/** Selects trip rows joined with the score computed under the current formula and threshold. */
const tripRowsSql = `SELECT trip.id, trip.adapter, trip.started_at, trip.last_sample_at, trip.ended_at,
    trip.utc_offset_minutes, s.formula_version AS scored_by, s.score, s.event_count
  FROM trip LEFT JOIN trip_score s ON s.trip_id = trip.id
    AND s.formula_version = ${scoreFormulaVersion}
    AND s.speeding_threshold_mph = ${defaultSpeedingThreshold}`;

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

/**
 * What a trip's score is computed from. No posted limits and no phone-handling detection
 * exist yet, so every sample has no limit and there are no phone events: the score treats both
 * as absent, the way the legacy formulas treat a trip without them.
 */
function scoringInput(db: SQLiteDatabase, id: TripId, utcOffsetMinutes: number | null) {
  const samples = z
    .array(sampleRow)
    .parse(db.getAllSync("SELECT at, speed_kmh FROM sample WHERE trip_id = ? ORDER BY seq", id));
  return {
    samples: samples.map((row) => ({
      at: row.at,
      speed: toMph(speedInMph({ kmh: row.speed_kmh })),
      speedLimit: null,
    })),
    phoneEvents: [],
    utcOffsetMinutes,
    speedingThreshold: defaultSpeedingThreshold,
  } satisfies ScoringInput;
}

/** The list's view of a score. */
function listed(tripScore: TripScore): ListedScore {
  return tripScore.kind === "unscored"
    ? tripScore
    : {
        kind: "scored",
        score: tripScore.score,
        band: tripScore.band,
        eventCount: tripScore.events.count,
      };
}

/**
 * Computes an ended trip's score from its samples and stores it under the current version, with
 * the facts Home reads. An unscored trip stores nulls.
 */
function storeScore(db: SQLiteDatabase, id: TripId) {
  const row = z
    .object({ utc_offset_minutes: z.number().int().nullable() })
    .parse(db.getFirstSync("SELECT utc_offset_minutes FROM trip WHERE id = ?", id));
  const tripScore = scoreTrip(scoringInput(db, id, row.utc_offset_minutes));
  const facts = tripScore.kind === "scored" ? storedFactsOf(tripScore) : null;
  db.runSync(
    `INSERT OR REPLACE INTO trip_score
       (trip_id, formula_version, speeding_threshold_mph, score, event_count, speed_control,
        acceleration, braking, high_speed, time_of_day, distraction, speeding_seconds,
        phone_pickups, habit_speed, habit_acceleration, habit_braking, habit_focus)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    scoreFormulaVersion,
    defaultSpeedingThreshold,
    facts?.score ?? null,
    tripScore.kind === "scored" ? tripScore.events.count : null,
    facts?.subScores.speedControl ?? null,
    facts?.subScores.acceleration ?? null,
    facts?.subScores.braking ?? null,
    facts?.subScores.highSpeed ?? null,
    facts?.subScores.timeOfDay ?? null,
    facts?.subScores.distraction ?? null,
    facts?.speedingSeconds ?? null,
    facts?.phonePickups ?? null,
    facts?.habits.speed ?? null,
    facts?.habits.acceleration ?? null,
    facts?.habits.braking ?? null,
    facts?.habits.focus ?? null,
  );
}

/**
 * Rescores, in one transaction, every ended trip whose stored score is missing or was computed
 * under another formula version or threshold. Runs each time the database opens, so a formula
 * change never leaves a stale number on screen.
 */
function rescoreStale(db: SQLiteDatabase) {
  const stale = z.array(idRow).parse(
    db.getAllSync(
      `SELECT trip.id FROM trip LEFT JOIN trip_score s ON s.trip_id = trip.id
         WHERE trip.ended_at IS NOT NULL AND (s.trip_id IS NULL OR s.formula_version != ?
           OR s.speeding_threshold_mph != ?)`,
      scoreFormulaVersion,
      defaultSpeedingThreshold,
    ),
  );
  if (stale.length > 0) db.withTransactionSync(() => stale.forEach(({ id }) => storeScore(db, id)));
}

/** A parsed row as the list shows it. Scores the trip from its samples when no current score is stored. */
function summaryOf(db: SQLiteDatabase, row: TripRow): TripSummary {
  const tripScore: ListedScore =
    row.scored_by === null
      ? listed(scoreTrip(scoringInput(db, row.id, row.utc_offset_minutes)))
      : row.score === null || row.event_count === null
        ? { kind: "unscored" }
        : {
            kind: "scored",
            score: row.score,
            band: bandOf(row.score),
            eventCount: row.event_count,
          };
  const base = { id: row.id, adapter: row.adapter, startedAt: row.started_at, score: tripScore };
  return row.ended_at === null
    ? { ...base, status: "open", lastSampleAt: row.last_sample_at }
    : { ...base, status: "ended", endedAt: row.ended_at };
}

/** Applies one write. Called inside the transaction of `apply`. */
function write(db: SQLiteDatabase, change: TripWrite) {
  switch (change.kind) {
    case "start": {
      const { trip, sample } = change;
      db.runSync(
        `INSERT INTO trip (id, adapter, started_at, last_sample_at, last_moved_at, utc_offset_minutes)
         VALUES (?, ?, ?, ?, ?, ?)`,
        trip.id,
        trip.adapter,
        trip.startedAt,
        trip.lastSampleAt,
        trip.lastMovedAt,
        // The phone's offset at the trip's start, in minutes east of UTC.
        -new Date(trip.startedAt).getTimezoneOffset(),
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
      storeScore(db, change.id);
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

/** The whole interface to trips on the device. */
type TripStorage = {
  /** Mints a new trip id from SQLite's random source. */
  mintTripId: () => TripId;
  /** The persisted trip state: the one open trip, recording or suspended, or idle. */
  loadState: () => Stored<TripState>;
  /** Applies a decision's writes in order, as one transaction: all of them or none. */
  apply: (writes: readonly TripWrite[]) => Stored<null>;
  /** The newest `limit` trips by start time, and the total count. */
  listTrips: (limit: number) => Stored<TripPage>;
  /** One trip and its scoring input, or null when no trip has this id. */
  readTrip: (id: TripId) => Stored<StoredTrip | null>;
  /**
   * The stored facts of every ended, scored trip that started at or after `since`, and of the
   * `newest` latest ended ones, newest first. Reads no samples.
   */
  scoredTrips: (since: number, newest: number) => Stored<readonly StoredTripFacts[]>;
};

/** The database once it opened. A failed open is not kept, so the next call tries again. */
let opened: TripStorage | null = null;

/**
 * Opens the trip database, migrating it and rescoring stale trips first, or returns the one
 * already open. The recorder writes through it and the trip screen reads through it.
 */
export function openTripStorage(): Stored<TripStorage> {
  if (opened) return { ok: true, value: opened };
  const result = attempt((): TripStorage => {
    const db = openDatabaseSync("wayborne.db");
    db.execSync("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    migrate(db);
    rescoreStale(db);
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
            .array(tripRow)
            .parse(db.getAllSync(`${tripRowsSql} ORDER BY trip.started_at DESC LIMIT ?`, limit))
            .map((row) => summaryOf(db, row)),
          total: countRow.parse(db.getFirstSync("SELECT COUNT(*) AS total FROM trip")).total,
        })),
      readTrip: (id) =>
        attempt(() => {
          const found = db.getFirstSync(`${tripRowsSql} WHERE trip.id = ?`, id);
          if (found === null) return null;
          const row = tripRow.parse(found);
          return {
            summary: summaryOf(db, row),
            input: scoringInput(db, row.id, row.utc_offset_minutes),
          };
        }),
      scoredTrips: (since, newest) =>
        attempt(() =>
          z.array(factsRow).parse(
            db.getAllSync(
              `SELECT trip.started_at, s.score, s.speed_control, s.acceleration, s.braking,
                 s.high_speed, s.time_of_day, s.distraction, s.speeding_seconds, s.phone_pickups,
                 s.habit_speed, s.habit_acceleration, s.habit_braking, s.habit_focus
               FROM trip JOIN trip_score s ON s.trip_id = trip.id
               WHERE trip.ended_at IS NOT NULL AND s.score IS NOT NULL
                 AND s.formula_version = ? AND s.speeding_threshold_mph = ?
                 AND (trip.started_at >= ? OR trip.id IN (
                   SELECT id FROM trip WHERE ended_at IS NOT NULL
                   ORDER BY started_at DESC LIMIT ?))
               ORDER BY trip.started_at DESC`,
              scoreFormulaVersion,
              defaultSpeedingThreshold,
              since,
              newest,
            ),
          ),
        ),
    };
  });
  if (result.ok) opened = result.value;
  return result;
}
