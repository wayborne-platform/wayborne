import { openDatabaseSync, type SQLiteDatabase } from "expo-sqlite";
import { z } from "zod";
import { speedInMph } from "@/features/adapter";
import {
  isMiles,
  isPostedMph,
  type Miles,
  type Position,
  type PostedMph,
  toPosition,
  tripDistance,
} from "@/features/location";
import {
  type Band,
  bandOf,
  defaultSpeedingThreshold,
  isScore,
  isTurningForce,
  type PhoneEvent,
  type Mph,
  type Score,
  type ScoringInput,
  type StoredTripFacts,
  scoreFormulaVersion,
  scoreTrip,
  storedFactsOf,
  type TripScore,
  toMph,
  toSpeedingThreshold,
  type TurningForce,
  type UnsafeTurn,
} from "@/features/score";
import { type ClockTime, isClockTime } from "@/lib/clock";
import type { ArchivedTrip } from "./archive";
import {
  type DriveEvent,
  isTripId,
  type Sample,
  type TripId,
  type TripState,
  type TripWrite,
} from "./lifecycle";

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
  // Where the phone was for each sample, or nulls when no fix was paired with it. Each trip's
  // start and end place names for its title, set once they are resolved (`places_resolved`),
  // either name null when nothing could name it. Each trip's distance as a stored fact, under
  // the facts version it was derived with: rows from before this migration are version 0, so
  // opening the database refills them. A cache of geocoded names by rounded coordinate, where a
  // null name is a position the geocoder could not name.
  `ALTER TABLE sample ADD COLUMN latitude REAL CHECK (latitude BETWEEN -90 AND 90);
  ALTER TABLE sample ADD COLUMN longitude REAL
    CHECK (longitude BETWEEN -180 AND 180 AND (latitude IS NULL) = (longitude IS NULL));
  ALTER TABLE trip ADD COLUMN start_place TEXT;
  ALTER TABLE trip ADD COLUMN end_place TEXT;
  ALTER TABLE trip ADD COLUMN places_resolved INTEGER NOT NULL DEFAULT 0
    CHECK (places_resolved IN (0, 1));
  ALTER TABLE trip_score ADD COLUMN facts_version INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE trip_score ADD COLUMN distance_miles REAL CHECK (distance_miles >= 0);
  CREATE TABLE place_name (key TEXT PRIMARY KEY NOT NULL, name TEXT) STRICT;`,
  // The posted limit at each sample's position, or null when none was known there. Each ended
  // trip's speeding events (clustered speeding pins), which Home's recent rows count; null on
  // rows from before this migration, which the formula version bump rescores.
  `ALTER TABLE sample ADD COLUMN speed_limit_mph INTEGER
    CHECK (speed_limit_mph BETWEEN 5 AND 85 AND speed_limit_mph % 5 = 0);
  ALTER TABLE trip_score ADD COLUMN speeding_events INTEGER CHECK (speeding_events >= 0);`,
  // Device settings, one row per setting, each value as text. A missing row is a setting the
  // driver never changed. `speeding_threshold_mph` is the threshold trips are scored at.
  `CREATE TABLE setting (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL) STRICT;`,
  // When each sample's position was measured (null on older samples, which then date it by the
  // sample), and the turning force of the newest motion reading when it was taken, or null when
  // the drive had none yet. The records that are not samples, in order per trip: standalone
  // unsafe-turning records with their force, and phone-handling events with their own fix or
  // none. Each ended trip's cornering habit; older rows are rescored by the formula version bump.
  `ALTER TABLE sample ADD COLUMN fix_at INTEGER CHECK (fix_at IS NULL OR latitude IS NOT NULL);
  ALTER TABLE sample ADD COLUMN turning_force REAL CHECK (turning_force >= 0);
  CREATE TABLE trip_event (
    trip_id TEXT NOT NULL REFERENCES trip (id),
    seq INTEGER NOT NULL,
    at INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN
      ('unsafe-turn', 'opened-while-driving', 'left-the-app', 'returned-to-the-app')),
    turning_force REAL CHECK (turning_force >= 0),
    latitude REAL CHECK (latitude BETWEEN -90 AND 90),
    longitude REAL CHECK (longitude BETWEEN -180 AND 180),
    CHECK ((kind = 'unsafe-turn') = (turning_force IS NOT NULL)),
    CHECK ((latitude IS NULL) = (longitude IS NULL)),
    CHECK (kind != 'unsafe-turn' OR latitude IS NULL),
    PRIMARY KEY (trip_id, seq)
  ) STRICT, WITHOUT ROWID;
  ALTER TABLE trip_score ADD COLUMN habit_cornering TEXT
    CHECK (habit_cornering IN ('good', 'dangerous'));`,
] as const;

/** The setting row holding the speeding threshold trips are scored at. */
const thresholdKey = "speeding_threshold_mph";

/**
 * Bump whenever what storage derives per trip beside the score changes (today the distance).
 * Stored facts carry the version they were derived with and are derived again when it differs.
 */
const factsVersion = 1;

/**
 * What the lists show of a trip's score: the chip, its band, the Trips events line
 * (`eventCount`), and Home's events text (`speedingEvents`).
 */
type ListedScore =
  | { kind: "unscored" }
  | { kind: "scored"; score: Score; band: Band; eventCount: number; speedingEvents: number };

/**
 * The place names a trip's title is built from. `pending` until the recorder has looked them up
 * after the trip ended; then each is the name of the first or last located sample, or null when
 * the trip had no location there or nothing could name it.
 */
export type TripPlaces =
  | { status: "pending" }
  | { status: "resolved"; start: string | null; end: string | null };

/**
 * A trip in the list, newest first. An open trip has not ended, so its last reading bounds it.
 * An ended trip's score and distance are the stored ones; an open trip's are computed from its
 * samples so far, as the legacy list does. `distance` is null with fewer than two located samples.
 */
export type TripSummary = {
  id: TripId;
  adapter: string;
  startedAt: ClockTime;
  score: ListedScore;
  distance: Miles | null;
  places: TripPlaces;
} & ({ status: "open"; lastSampleAt: ClockTime } | { status: "ended"; endedAt: ClockTime });

/** An ended trip whose place names are pending, with the positions they are looked up for. */
type PendingPlaces = { id: TripId; start: Position | null; end: Position | null };

/** What the list shows of a trip's facts. */
type ListedFacts = { score: ListedScore; distance: Miles | null };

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
const postedMph = z.custom<PostedMph>((value) => typeof value === "number" && isPostedMph(value));
const turningForce = z.custom<TurningForce>(
  (value) => typeof value === "number" && isTurningForce(value),
);
const sampleRow = z.object({
  at: clockTime,
  speed_kmh: z.number().int().nonnegative(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  fix_at: clockTime.nullable(),
  speed_limit_mph: postedMph.nullable(),
  turning_force: turningForce.nullable(),
});

/** A stored latitude and longitude as a position. Both null is a sample without a fix. */
const positionColumns = z
  .object({ latitude: z.number().nullable(), longitude: z.number().nullable() })
  .transform(({ latitude, longitude }, context) => {
    if (latitude === null || longitude === null) return null;
    const position = toPosition(latitude, longitude);
    if (position === null) context.addIssue({ code: "custom", message: "Not a position." });
    return position;
  });
const miles = z.custom<Miles>((value) => typeof value === "number" && isMiles(value));

/** A stored turn or phone event, parsed into its kind. */
const eventRow = z
  .object({
    at: clockTime,
    kind: z.enum(["unsafe-turn", "opened-while-driving", "left-the-app", "returned-to-the-app"]),
    turning_force: turningForce.nullable(),
    latitude: z.number().nullable(),
    longitude: z.number().nullable(),
  })
  .transform((row, context): DriveEvent => {
    if (row.kind !== "unsafe-turn")
      return { kind: row.kind, at: row.at, position: positionColumns.parse(row) };
    if (row.turning_force !== null) return { kind: row.kind, at: row.at, force: row.turning_force };
    context.addIssue({ code: "custom", message: "An unsafe turn needs its force." });
    return z.NEVER;
  });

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
  speeding_events: z.number().int().nonnegative().nullable(),
  distance_miles: miles.nullable(),
  start_place: z.string().nullable(),
  end_place: z.string().nullable(),
  places_resolved: z.union([z.literal(0), z.literal(1)]),
});
type TripRow = z.infer<typeof tripRow>;

const habitOutcome = z.enum(["good", "dangerous"]).nullable();

/** A stored `json_array(latitude, longitude)` as a position, or null for none. */
const jsonPosition = z
  .string()
  .nullable()
  .transform((text, context) => {
    if (text === null) return null;
    const pair = z.tuple([z.number(), z.number()]).safeParse(JSON.parse(text));
    const position = pair.success ? toPosition(...pair.data) : null;
    if (position === null) context.addIssue({ code: "custom", message: "Not a position." });
    return position;
  });
const pendingRow = z.object({ id: tripId, start: jsonPosition, end: jsonPosition });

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
    habit_cornering: habitOutcome,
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
      cornering: row.habit_cornering,
    },
  }));

/**
 * Selects trip rows joined with the facts stored under the current versions and the threshold
 * bound to its one parameter.
 */
const tripRowsSql = `SELECT trip.id, trip.adapter, trip.started_at, trip.last_sample_at, trip.ended_at,
    trip.utc_offset_minutes, trip.start_place, trip.end_place, trip.places_resolved,
    s.formula_version AS scored_by, s.score, s.event_count, s.speeding_events, s.distance_miles
  FROM trip LEFT JOIN trip_score s ON s.trip_id = trip.id
    AND s.formula_version = ${scoreFormulaVersion}
    AND s.facts_version = ${factsVersion}
    AND s.speeding_threshold_mph = ?`;

const settingRow = z.object({ value: z.string() });

/** One setting's stored text, or null when the row does not exist. */
function readSetting(db: SQLiteDatabase, key: string) {
  const row = db.getFirstSync("SELECT value FROM setting WHERE key = ?", key);
  return row === null ? null : settingRow.parse(row).value;
}

/** Stores one setting's text, replacing any earlier value. */
function writeSetting(db: SQLiteDatabase, key: string, value: string) {
  db.runSync("INSERT OR REPLACE INTO setting (key, value) VALUES (?, ?)", key, value);
}

/** The stored speeding threshold, or the default when none is stored or it does not parse. */
function readThreshold(db: SQLiteDatabase): Mph {
  const text = readSetting(db, thresholdKey);
  const parsed = text !== null && /^\d+$/.test(text) ? toSpeedingThreshold(Number(text)) : null;
  return parsed ?? defaultSpeedingThreshold;
}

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

/** One sample as scoring reads it, whether it came from the database or from an archive. */
type ScoredSample = {
  at: ClockTime;
  speedKmh: number;
  speedLimitMph: PostedMph | null;
  position: Position | null;
  fixAt: ClockTime | null;
  turning: TurningForce | null;
};

/**
 * What a trip's score and distance are computed from: each sample's OBD speed, position and its
 * fix time, posted limit and motion snapshot, and each unsafe-turning record and phone event, in
 * order, scored at `threshold`. Stored trips and imported trips both go through it, so both score
 * the same way.
 */
function scoringOf(
  rows: readonly ScoredSample[],
  events: readonly DriveEvent[],
  utcOffsetMinutes: number | null,
  threshold: Mph,
) {
  const samples = rows.map((row) => ({
    at: row.at,
    speed: toMph(speedInMph({ kmh: row.speedKmh })),
    speedLimit: row.speedLimitMph === null ? null : toMph(row.speedLimitMph),
    position: row.position,
    fixAt: row.fixAt,
    turning: row.turning,
  }));
  const input = {
    samples,
    turns: events.flatMap((event): UnsafeTurn[] =>
      event.kind === "unsafe-turn" ? [{ at: event.at, force: event.force }] : [],
    ),
    phoneEvents: events.flatMap((event): PhoneEvent[] =>
      event.kind === "unsafe-turn" ? [] : [event],
    ),
    utcOffsetMinutes,
    speedingThreshold: threshold,
  } satisfies ScoringInput;
  const positions = samples.flatMap(({ position }) => position ?? []);
  return { input, distance: tripDistance(positions) };
}

/** A trip's scoring input and distance, read from its stored samples and events. */
function readSamples(
  db: SQLiteDatabase,
  id: TripId,
  utcOffsetMinutes: number | null,
  threshold: Mph,
) {
  const rows = z
    .array(sampleRow)
    .parse(
      db.getAllSync(
        `SELECT at, speed_kmh, latitude, longitude, fix_at, speed_limit_mph, turning_force
           FROM sample WHERE trip_id = ? ORDER BY seq`,
        id,
      ),
    )
    .map((row): ScoredSample => ({
      at: row.at,
      speedKmh: row.speed_kmh,
      speedLimitMph: row.speed_limit_mph,
      position: positionColumns.parse(row),
      fixAt: row.fix_at,
      turning: row.turning_force,
    }));
  const events = z
    .array(eventRow)
    .parse(
      db.getAllSync(
        "SELECT at, kind, turning_force, latitude, longitude FROM trip_event WHERE trip_id = ? ORDER BY seq",
        id,
      ),
    );
  return scoringOf(rows, events, utcOffsetMinutes, threshold);
}

/** An archive trip's scoring input and distance, from its parsed values, without reading it back. */
function archivedScoring(trip: ArchivedTrip, threshold: Mph) {
  const placed = (point: { latitude: number; longitude: number } | null) => {
    if (point === null) return null;
    const position = toPosition(point.latitude, point.longitude);
    if (position === null) throw new Error("An archive position is out of range.");
    return position;
  };
  const rows = trip.samples.map((sample): ScoredSample => ({
    at: sample.at,
    speedKmh: sample.speedKmh,
    speedLimitMph: sample.speedLimitMph,
    position: placed(sample.position),
    fixAt: sample.position?.fixAt ?? null,
    turning: sample.turningForce,
  }));
  const events = trip.events.map((event): DriveEvent =>
    event.kind === "unsafe-turn"
      ? { kind: event.kind, at: event.at, force: event.turningForce }
      : { kind: event.kind, at: event.at, position: placed(event.position) },
  );
  return scoringOf(rows, events, trip.utcOffsetMinutes, threshold);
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
        speedingEvents: tripScore.events.speedingEvents,
      };
}

/**
 * Computes an ended trip's score and distance from its samples at `threshold` and stores them
 * under the current versions and that threshold, with the facts Home reads. An unscored trip
 * stores null score facts.
 */
function storeScore(db: SQLiteDatabase, id: TripId, threshold: Mph) {
  const row = z
    .object({ utc_offset_minutes: z.number().int().nullable() })
    .parse(db.getFirstSync("SELECT utc_offset_minutes FROM trip WHERE id = ?", id));
  storeFacts(db, id, readSamples(db, id, row.utc_offset_minutes, threshold), threshold);
}

/** Scores a trip from its scoring input and stores the facts, as `storeScore` describes. */
function storeFacts(
  db: SQLiteDatabase,
  id: TripId,
  { input, distance }: ReturnType<typeof scoringOf>,
  threshold: Mph,
) {
  const tripScore = scoreTrip(input);
  const facts = tripScore.kind === "scored" ? storedFactsOf(tripScore) : null;
  db.runSync(
    `INSERT OR REPLACE INTO trip_score
       (trip_id, formula_version, facts_version, speeding_threshold_mph, distance_miles, score,
        event_count, speeding_events, speed_control, acceleration, braking, high_speed,
        time_of_day, distraction, speeding_seconds, phone_pickups, habit_speed,
        habit_acceleration, habit_braking, habit_focus, habit_cornering)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    scoreFormulaVersion,
    factsVersion,
    threshold,
    distance,
    facts?.score ?? null,
    tripScore.kind === "scored" ? tripScore.events.count : null,
    tripScore.kind === "scored" ? tripScore.events.speedingEvents : null,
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
    facts?.habits.cornering ?? null,
  );
}

/**
 * Rescores every ended trip whose stored facts are missing or were derived under another formula
 * version, facts version or threshold than `threshold`. Runs each time the database opens, so a
 * formula or facts change never leaves a stale number on screen, and when the driver changes the
 * threshold, inside the transaction that stores it.
 */
function rescoreStale(db: SQLiteDatabase, threshold: Mph) {
  const stale = z.array(idRow).parse(
    db.getAllSync(
      `SELECT trip.id FROM trip LEFT JOIN trip_score s ON s.trip_id = trip.id
         WHERE trip.ended_at IS NOT NULL AND (s.trip_id IS NULL OR s.formula_version != ?
           OR s.facts_version != ? OR s.speeding_threshold_mph != ?)`,
      scoreFormulaVersion,
      factsVersion,
      threshold,
    ),
  );
  stale.forEach(({ id }) => storeScore(db, id, threshold));
}

/** The facts a row stored, or null when none are current. */
function storedOf(row: TripRow): ListedFacts | null {
  if (row.scored_by === null) return null;
  return {
    score:
      row.score === null || row.event_count === null || row.speeding_events === null
        ? { kind: "unscored" }
        : {
            kind: "scored",
            score: row.score,
            band: bandOf(row.score),
            eventCount: row.event_count,
            speedingEvents: row.speeding_events,
          },
    distance: row.distance_miles,
  };
}

/** A trip's facts computed from its samples: an open trip's, or one with no current stored facts. */
function measuredOf(db: SQLiteDatabase, row: TripRow, threshold: Mph): ListedFacts {
  const { input, distance } = readSamples(db, row.id, row.utc_offset_minutes, threshold);
  return { score: listed(scoreTrip(input)), distance };
}

/**
 * A parsed row as the list shows it. Scores the trip at `threshold` and measures its distance
 * from its samples when no current facts are stored.
 */
function summaryOf(db: SQLiteDatabase, row: TripRow, threshold: Mph): TripSummary {
  const facts = storedOf(row) ?? measuredOf(db, row, threshold);
  const places: TripPlaces =
    row.places_resolved === 1
      ? { status: "resolved", start: row.start_place, end: row.end_place }
      : { status: "pending" };
  const base = { id: row.id, adapter: row.adapter, startedAt: row.started_at, ...facts, places };
  return row.ended_at === null
    ? { ...base, status: "open", lastSampleAt: row.last_sample_at }
    : { ...base, status: "ended", endedAt: row.ended_at };
}

/** Applies one write; an ending trip is scored at `threshold`. Called inside the transaction of `apply`. */
function write(db: SQLiteDatabase, change: TripWrite, threshold: Mph) {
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
      storeScore(db, change.id, threshold);
      return;
    case "event":
      insertEvent(db, change.id, change.event);
      return;
  }
}

/** Appends a turn or phone event as its trip's next event. */
function insertEvent(db: SQLiteDatabase, id: TripId, event: DriveEvent) {
  const position = event.kind === "unsafe-turn" ? null : event.position;
  db.runSync(
    `INSERT INTO trip_event (trip_id, seq, at, kind, turning_force, latitude, longitude)
     VALUES (?, (SELECT COALESCE(MAX(seq), -1) + 1 FROM trip_event WHERE trip_id = ?), ?, ?, ?, ?, ?)`,
    id,
    id,
    event.at,
    event.kind,
    event.kind === "unsafe-turn" ? event.force : null,
    position?.latitude ?? null,
    position?.longitude ?? null,
  );
}

/** Appends a sample as its trip's next sequence number. */
function insertSample(db: SQLiteDatabase, id: TripId, sample: Sample) {
  db.runSync(
    `INSERT INTO sample
       (trip_id, seq, at, speed_kmh, rpm, throttle_percent, latitude, longitude, fix_at,
        speed_limit_mph, turning_force)
     VALUES (?, (SELECT COALESCE(MAX(seq), -1) + 1 FROM sample WHERE trip_id = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    id,
    sample.at,
    sample.speedKmh,
    sample.rpm,
    sample.throttlePercent,
    sample.position?.latitude ?? null,
    sample.position?.longitude ?? null,
    sample.position === null ? null : sample.fixAt,
    sample.speedLimit,
    sample.turning,
  );
}

/** A stored sample as an archive holds it. */
const archivedSampleRow = z
  .object({
    at: clockTime,
    speed_kmh: z.number().int().nonnegative(),
    rpm: z.number(),
    throttle_percent: z.number(),
    latitude: z.number().nullable(),
    longitude: z.number().nullable(),
    fix_at: clockTime.nullable(),
    speed_limit_mph: postedMph.nullable(),
    turning_force: turningForce.nullable(),
  })
  .transform((row): ArchivedTrip["samples"][number] => ({
    at: row.at,
    speedKmh: row.speed_kmh,
    rpm: row.rpm,
    throttlePercent: row.throttle_percent,
    position:
      row.latitude === null || row.longitude === null
        ? null
        : { latitude: row.latitude, longitude: row.longitude, fixAt: row.fix_at },
    speedLimitMph: row.speed_limit_mph,
    turningForce: row.turning_force,
  }));

/** A stored trip row as an archive holds it, before its samples and events are added. */
const archivedTripRow = z.object({
  id: tripId,
  adapter: z.string(),
  started_at: clockTime,
  last_sample_at: clockTime,
  ended_at: clockTime.nullable(),
  utc_offset_minutes: z.number().int().nullable(),
  start_place: z.string().nullable(),
  end_place: z.string().nullable(),
  places_resolved: z.union([z.literal(0), z.literal(1)]),
});

/** Reads one stored trip, its samples and its events as an archive trip. */
function archivedTripOf(db: SQLiteDatabase, row: z.infer<typeof archivedTripRow>): ArchivedTrip {
  const samples = z.array(archivedSampleRow).parse(
    db.getAllSync(
      `SELECT at, speed_kmh, rpm, throttle_percent, latitude, longitude, fix_at, speed_limit_mph,
           turning_force FROM sample WHERE trip_id = ? ORDER BY seq`,
      row.id,
    ),
  );
  const events = z
    .array(eventRow)
    .parse(
      db.getAllSync(
        "SELECT at, kind, turning_force, latitude, longitude FROM trip_event WHERE trip_id = ? ORDER BY seq",
        row.id,
      ),
    )
    .map((event): ArchivedTrip["events"][number] =>
      event.kind === "unsafe-turn"
        ? { kind: event.kind, at: event.at, turningForce: event.force }
        : {
            kind: event.kind,
            at: event.at,
            position: event.position && {
              latitude: event.position.latitude,
              longitude: event.position.longitude,
            },
          },
    );
  return {
    id: row.id,
    adapter: row.adapter,
    startedAt: row.started_at,
    lastSampleAt: row.last_sample_at,
    endedAt: row.ended_at,
    utcOffsetMinutes: row.utc_offset_minutes,
    places: row.places_resolved === 1 ? { start: row.start_place, end: row.end_place } : null,
    samples,
    events,
  };
}

/** The trips to read into an archive: one by id, or every trip. */
export type ArchiveScope = { kind: "trip"; id: TripId } | { kind: "history" };

/**
 * How an import's write went: trips added, and trips skipped because a local trip has the same id;
 * or nothing written because a trip is open.
 */
type ImportWrite = { kind: "written"; added: number; kept: number } | { kind: "trip-open" };

/**
 * Inserts archive trips the device does not have, in the order `trips` yields them, and scores
 * each at `threshold` from its parsed values. A trip whose id exists locally is kept as it is. A
 * trip with no end ends at its last reading, so an import never opens a trip. Writes nothing while
 * a trip is open. A trip's samples go in as one JSON array that SQLite expands with `json_each`,
 * so 1,800 samples cross into native code as one value instead of 19,800. Called inside one
 * transaction, so a throw from `trips` or a statement leaves nothing written.
 */
function insertArchivedTrips(
  db: SQLiteDatabase,
  trips: Iterable<ArchivedTrip>,
  threshold: Mph,
): ImportWrite {
  if (db.getFirstSync("SELECT 1 FROM trip WHERE ended_at IS NULL") !== null)
    return { kind: "trip-open" };
  const exists = db.prepareSync("SELECT 1 FROM trip WHERE id = ?");
  const samples = db.prepareSync(
    `INSERT INTO sample (trip_id, seq, at, speed_kmh, rpm, throttle_percent, latitude, longitude,
       fix_at, speed_limit_mph, turning_force)
     SELECT ?, key, json_extract(value, '$.at'), json_extract(value, '$.speedKmh'),
       json_extract(value, '$.rpm'), json_extract(value, '$.throttlePercent'),
       json_extract(value, '$.position.latitude'), json_extract(value, '$.position.longitude'),
       json_extract(value, '$.position.fixAt'), json_extract(value, '$.speedLimitMph'),
       json_extract(value, '$.turningForce')
     FROM json_each(?)`,
  );
  const event = db.prepareSync(
    `INSERT INTO trip_event (trip_id, seq, at, kind, turning_force, latitude, longitude)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  try {
    let added = 0;
    let kept = 0;
    for (const trip of trips) {
      if (exists.executeSync(trip.id).getFirstSync() !== null) {
        kept += 1;
        continue;
      }
      db.runSync(
        `INSERT INTO trip (id, adapter, started_at, last_sample_at, ended_at, utc_offset_minutes,
           start_place, end_place, places_resolved) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        trip.id,
        trip.adapter,
        trip.startedAt,
        trip.lastSampleAt,
        trip.endedAt ?? trip.lastSampleAt,
        trip.utcOffsetMinutes,
        trip.places?.start ?? null,
        trip.places?.end ?? null,
        trip.places === null ? 0 : 1,
      );
      samples.executeSync(trip.id, JSON.stringify(trip.samples));
      trip.events.forEach((row, seq) => {
        const position = row.kind === "unsafe-turn" ? null : row.position;
        event.executeSync(
          trip.id,
          seq,
          row.at,
          row.kind,
          row.kind === "unsafe-turn" ? row.turningForce : null,
          position?.latitude ?? null,
          position?.longitude ?? null,
        );
      });
      storeFacts(db, trip.id, archivedScoring(trip, threshold), threshold);
      added += 1;
    }
    return { kind: "written", added, kept };
  } finally {
    exists.finalizeSync();
    samples.finalizeSync();
    event.finalizeSync();
  }
}

/** The whole interface to trips on the device. */
export type TripStorage = {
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
  /**
   * Up to `limit` ended trips whose place names are pending, newest first, each with its first
   * and last located positions (null when it has none).
   */
  pendingPlaces: (limit: number) => Stored<readonly PendingPlaces[]>;
  /** Stores a trip's resolved start and end names, which turns its places resolved. */
  storePlaces: (id: TripId, start: string | null, end: string | null) => Stored<null>;
  /** The cached name under a coordinate key: a name, null for a position nothing could name, or undefined when not cached. */
  cachedPlaceName: (key: string) => Stored<string | null | undefined>;
  /** Caches a geocoded name, or null for a position nothing could name, under a coordinate key. */
  cachePlaceName: (key: string, name: string | null) => Stored<null>;
  /** The threshold trips are scored at: the stored one, or the default when none is stored. */
  speedingThreshold: () => Mph;
  /**
   * Stores a new speeding threshold and rescores every ended trip at it, as one transaction, so
   * the stored threshold and the stored scores never disagree. Every later read scores at it.
   */
  changeSpeedingThreshold: (threshold: Mph) => Stored<null>;
  /** A device setting's stored text, or null when it was never set. The threshold is not one of these. */
  readSetting: (key: string) => Stored<string | null>;
  /** Stores a device setting's text. */
  writeSetting: (key: string, value: string) => Stored<null>;
  /** Deletes a device setting, so it reads as never set. Deleting a missing one does nothing. */
  removeSetting: (key: string) => Stored<null>;
  /** The ids of the trips in scope, oldest first; an unknown id reads none. */
  archiveTripIds: (scope: ArchiveScope) => Stored<readonly TripId[]>;
  /** One trip with its samples and events as an archive holds it, or null when no trip has this id. */
  archiveTrip: (id: TripId) => Stored<ArchivedTrip | null>;
  /**
   * Adds the archive trips `trips` yields that the device does not have and scores them, as one
   * transaction: all of them or, on any failure (a throw from `trips` included), none. Never
   * touches an existing trip, and writes nothing while a trip is open.
   */
  importTrips: (trips: Iterable<ArchivedTrip>) => Stored<ImportWrite>;
};

/** The database once it opened. A failed open is not kept, so the next call tries again. */
let opened: TripStorage | null = null;

/**
 * Opens the trip database, migrating it and rescoring stale trips at the stored threshold first,
 * or returns the one already open. The recorder writes through it, the trip screen reads through
 * it, and the settings feature keeps its device settings in it.
 */
export function openTripStorage(): Stored<TripStorage> {
  if (opened) return { ok: true, value: opened };
  const result = attempt((): TripStorage => {
    const db = openDatabaseSync("wayborne.db");
    db.execSync("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    migrate(db);
    let threshold = readThreshold(db);
    db.withTransactionSync(() => rescoreStale(db, threshold));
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
            db.withTransactionSync(() => writes.forEach((change) => write(db, change, threshold)));
          return null;
        }),
      listTrips: (limit) =>
        attempt(() => ({
          trips: z
            .array(tripRow)
            .parse(
              db.getAllSync(
                `${tripRowsSql} ORDER BY trip.started_at DESC LIMIT ?`,
                threshold,
                limit,
              ),
            )
            .map((row) => summaryOf(db, row, threshold)),
          total: countRow.parse(db.getFirstSync("SELECT COUNT(*) AS total FROM trip")).total,
        })),
      readTrip: (id) =>
        attempt(() => {
          const found = db.getFirstSync(`${tripRowsSql} WHERE trip.id = ?`, threshold, id);
          if (found === null) return null;
          const row = tripRow.parse(found);
          return {
            summary: summaryOf(db, row, threshold),
            input: readSamples(db, row.id, row.utc_offset_minutes, threshold).input,
          };
        }),
      scoredTrips: (since, newest) =>
        attempt(() =>
          z.array(factsRow).parse(
            db.getAllSync(
              `SELECT trip.started_at, s.score, s.speed_control, s.acceleration, s.braking,
                 s.high_speed, s.time_of_day, s.distraction, s.speeding_seconds, s.phone_pickups,
                 s.habit_speed, s.habit_acceleration, s.habit_braking, s.habit_focus,
                 s.habit_cornering
               FROM trip JOIN trip_score s ON s.trip_id = trip.id
               WHERE trip.ended_at IS NOT NULL AND s.score IS NOT NULL
                 AND s.formula_version = ? AND s.speeding_threshold_mph = ?
                 AND (trip.started_at >= ? OR trip.id IN (
                   SELECT id FROM trip WHERE ended_at IS NOT NULL
                   ORDER BY started_at DESC LIMIT ?))
               ORDER BY trip.started_at DESC`,
              scoreFormulaVersion,
              threshold,
              since,
              newest,
            ),
          ),
        ),
      pendingPlaces: (limit) =>
        attempt(() => {
          const endpoint = (order: "ASC" | "DESC") =>
            `(SELECT json_array(latitude, longitude) FROM sample
               WHERE trip_id = trip.id AND latitude IS NOT NULL ORDER BY seq ${order} LIMIT 1)`;
          return z.array(pendingRow).parse(
            db.getAllSync(
              `SELECT id, ${endpoint("ASC")} AS start, ${endpoint("DESC")} AS end FROM trip
                 WHERE ended_at IS NOT NULL AND places_resolved = 0
                 ORDER BY started_at DESC LIMIT ?`,
              limit,
            ),
          );
        }),
      storePlaces: (id, start, end) =>
        attempt(() => {
          db.runSync(
            "UPDATE trip SET start_place = ?, end_place = ?, places_resolved = 1 WHERE id = ?",
            start,
            end,
            id,
          );
          return null;
        }),
      cachedPlaceName: (key) =>
        attempt(() => {
          const row = db.getFirstSync("SELECT name FROM place_name WHERE key = ?", key);
          return row === null
            ? undefined
            : z.object({ name: z.string().nullable() }).parse(row).name;
        }),
      cachePlaceName: (key, name) =>
        attempt(() => {
          db.runSync("INSERT OR REPLACE INTO place_name (key, name) VALUES (?, ?)", key, name);
          return null;
        }),
      speedingThreshold: () => threshold,
      changeSpeedingThreshold: (next) =>
        attempt(() => {
          db.withTransactionSync(() => {
            writeSetting(db, thresholdKey, String(next));
            rescoreStale(db, next);
          });
          threshold = next;
          return null;
        }),
      readSetting: (key) => attempt(() => readSetting(db, key)),
      writeSetting: (key, value) =>
        attempt(() => {
          if (key === thresholdKey)
            throw new Error("Change the threshold with changeSpeedingThreshold.");
          writeSetting(db, key, value);
          return null;
        }),
      removeSetting: (key) =>
        attempt(() => {
          if (key === thresholdKey) throw new Error("The threshold cannot be removed.");
          db.runSync("DELETE FROM setting WHERE key = ?", key);
          return null;
        }),
      archiveTripIds: (scope) =>
        attempt(() =>
          z
            .array(idRow)
            .parse(
              db.getAllSync(
                `SELECT id FROM trip ${scope.kind === "trip" ? "WHERE id = ?" : ""} ORDER BY started_at`,
                ...(scope.kind === "trip" ? [scope.id] : []),
              ),
            )
            .map(({ id }) => id),
        ),
      archiveTrip: (id) =>
        attempt(() => {
          const row = db.getFirstSync(
            `SELECT id, adapter, started_at, last_sample_at, ended_at, utc_offset_minutes,
               start_place, end_place, places_resolved FROM trip WHERE id = ?`,
            id,
          );
          return row === null ? null : archivedTripOf(db, archivedTripRow.parse(row));
        }),
      importTrips: (trips) =>
        attempt(() => {
          let result: ImportWrite = { kind: "trip-open" };
          db.withTransactionSync(() => {
            result = insertArchivedTrips(db, trips, threshold);
          });
          return result;
        }),
    };
  });
  if (result.ok) opened = result.value;
  return result;
}
