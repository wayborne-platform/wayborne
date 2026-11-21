import { z } from "zod";
import { isPostedMph, type PostedMph } from "@/features/location";
import { isTurningForce, type PhoneEventKind, type TurningForce } from "@/features/score";
import { type ClockTime, isClockTime } from "@/lib/clock";
import { ArchiveShapeError, scanArchive } from "./archiveScan";
import { isTripId, type TripId } from "./lifecycle";

/*
 * The trip archive: this app's portable file for one trip or the whole history. This schema is
 * the format's specification. The exporter writes values of these types and the importer parses
 * files with these schemas, so the shape is written once, here.
 *
 * The importer reads a file twice, a trip at a time (see `checkTripArchive` and `archivedTrips`),
 * and the exporter writes it a trip at a time (`archiveText`), so neither holds a whole history.
 *
 * Version 1 holds what a trip is made of, never what is derived from it: stored scores, distances
 * and the place-name cache stay out, and an imported trip is scored again by this app's formula.
 * Recorder bookkeeping for an open trip (when it last moved, when its adapter was lost) stays out
 * too, as in the legacy format: an imported trip is always ended. Every time is a whole number of
 * milliseconds since 1970-01-01 UTC, as the recorder stamps it.
 */

/** The format name every archive of this app carries. */
const archiveFormat = "wayborne-trips";
/** The highest schema version this app reads and the one it writes. */
const archiveSchemaVersion = 1;
/** The legacy app's archive format name, recognised only to refuse it. */
const legacyFormat = "wayborne-trip-data";

const time = z.custom<ClockTime>(
  (value) => typeof value === "number" && Number.isInteger(value) && isClockTime(value),
  "must be a time in whole milliseconds",
);
const tripId = z.custom<TripId>(
  (value) => typeof value === "string" && isTripId(value),
  "must be a trip id of 32 lower-case hex digits",
);
const postedMph = z.custom<PostedMph>(
  (value) => typeof value === "number" && isPostedMph(value),
  "must be a posted limit from 5 to 85 mph in steps of 5",
);
const turningForce = z.custom<TurningForce>(
  (value) => typeof value === "number" && isTurningForce(value),
  "must be a turning force of 0 or more",
);
/** Decimal degrees. */
const coordinates = {
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
};

/** One reading the adapter gave, as the recorder stored it. */
const archivedSample = z.object({
  /** When the reading arrived. */
  at: time,
  /** OBD speed in km/h, PID 0D's byte. */
  speedKmh: z.int().min(0).max(255),
  rpm: z.number().min(0),
  throttlePercent: z.number().min(0).max(100),
  /**
   * Where the phone was, or null when no fresh fix was paired with the reading. `fixAt` is when
   * that fix was measured, null on samples recorded before fix times were kept.
   */
  position: z.object({ ...coordinates, fixAt: time.nullable() }).nullable(),
  /** The posted limit known at the position, or null when none was known. */
  speedLimitMph: postedMph.nullable(),
  /** The newest motion reading's turning force when the sample was taken, or null for none. */
  turningForce: turningForce.nullable(),
});

const phoneEventKinds = [
  "opened-while-driving",
  "left-the-app",
  "returned-to-the-app",
] as const satisfies readonly PhoneEventKind[];

/** A record of the trip that is not a sample: an unsafe turn, or a phone-handling event. */
const archivedEvent = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("unsafe-turn"), at: time, turningForce }),
  z.object({
    kind: z.enum(phoneEventKinds),
    at: time,
    /** Where the phone was, or null when it had no fix. */
    position: z.object(coordinates).nullable(),
  }),
]);

/** One trip with everything it is rebuilt from. */
const archivedTrip = z
  .object({
    /** The trip's identity. An import keeps the local trip when one has the same id. */
    id: tripId,
    /** The name of the adapter that recorded it. */
    adapter: z.string(),
    /** The first reading. */
    startedAt: time,
    /** The newest reading, which is later than the last sample when repeated stops were not stored. */
    lastSampleAt: time,
    /** When the trip ended, or null when it was still open at export. */
    endedAt: time.nullable(),
    /** The phone's offset from UTC in minutes east when the trip started, or null when unknown. */
    utcOffsetMinutes: z.int().min(-1440).max(1440).nullable(),
    /** The start and end place names its title shows, or null while they were not looked up. */
    places: z.object({ start: z.string().nullable(), end: z.string().nullable() }).nullable(),
    /** Every stored reading in order. A trip always has at least its first one. */
    samples: z.array(archivedSample).min(1),
    /** Its turns and phone events in order. */
    events: z.array(archivedEvent),
  })
  .superRefine((trip, context) => {
    const problem = (message: string) => context.addIssue({ code: "custom", message });
    const first = trip.samples[0];
    const last = trip.samples.at(-1);
    if (first && first.at < trip.startedAt) problem("has a sample before the trip started");
    if (last && last.at > trip.lastSampleAt) problem("has a sample after its last reading");
    if (
      trip.samples.some(
        (sample, index) => index > 0 && sample.at < (trip.samples[index - 1]?.at ?? 0),
      )
    )
      problem("has samples out of time order");
    if (trip.endedAt !== null && trip.endedAt < trip.startedAt) problem("ends before it starts");
  });

/**
 * Everything in an archive but its trips. The whole file is one JSON object holding these members
 * and `trips`, an array of `archivedTrip`, in any order: a `trip` archive holds exactly one trip, a
 * `history` any number, and no two trips share an id.
 */
const archiveHeaderSchema = z.object({
  format: z.literal(archiveFormat),
  schemaVersion: z.literal(archiveSchemaVersion),
  /** `trip` for one trip's export, `history` for every trip on the phone. */
  kind: z.enum(["trip", "history"]),
  /** When the file was written, as an ISO 8601 UTC time. */
  exportedAt: z.iso.datetime(),
  /** The version of the app that wrote it, or null when the app did not know its own. */
  appVersion: z.string().nullable(),
});

/** An archive's members other than its trips. */
export type ArchiveHeader = z.infer<typeof archiveHeaderSchema>;
/** One trip in an archive. */
export type ArchivedTrip = z.infer<typeof archivedTrip>;

/** Why a file was not imported. Each reason has its own message for the driver. */
export type ArchiveRefusal =
  | { reason: "not-an-archive" }
  | { reason: "legacy" }
  | { reason: "newer-version"; version: number }
  /** `problem` names where and what, for example "Trip 2, sample 14, speedKmh: ...". */
  | { reason: "malformed"; problem: string };

/** The header of an archive of `kind` written now by this app. */
export function archiveHeader(
  kind: ArchiveHeader["kind"],
  appVersion: string | null,
): ArchiveHeader {
  return {
    format: archiveFormat,
    schemaVersion: archiveSchemaVersion,
    kind,
    exportedAt: new Date().toISOString(),
    appVersion,
  };
}

/**
 * An archive's JSON text in pieces: the header, then one piece per trip as `trips` yields it, then
 * the close. Joined, the pieces are exactly `JSON.stringify` of the archive, but a large history
 * never has to exist as one string or one value. A `trip` archive must be given exactly one trip.
 */
export function* archiveText(header: ArchiveHeader, trips: Iterable<ArchivedTrip>) {
  yield `${JSON.stringify(header).slice(0, -1)},"trips":[`;
  let separator = "";
  for (const trip of trips) {
    yield separator + JSON.stringify(trip);
    separator = ",";
  }
  yield "]}";
}

/** The words for an issue's path: `["trips", 1, "samples", 13, "speedKmh"]` reads "Trip 2, sample 14, speedKmh". */
function placeOf(path: readonly PropertyKey[]) {
  const words: string[] = [];
  path.forEach((key, index) => {
    const parent = path[index - 1];
    if (typeof key === "number") {
      const noun =
        parent === "trips"
          ? "trip"
          : parent === "samples"
            ? "sample"
            : parent === "events"
              ? "event"
              : "item";
      words.push(`${noun} ${key + 1}`);
    } else if (key !== "trips" && key !== "samples" && key !== "events") words.push(String(key));
  });
  const text = words.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The first issue of a failed parse in words, placed under `path`. */
function problemOf(error: z.ZodError, path: readonly PropertyKey[]) {
  const [issue] = error.issues;
  return issue
    ? `${placeOf([...path, ...issue.path]) || "The archive"}: ${issue.message}`
    : "Unknown problem";
}

/** Whether text starts like a legacy JSON Lines trip log: a first line holding one record. */
function isLegacyLog(text: string) {
  const line = text.split("\n").find((candidate) => candidate.trim() !== "");
  if (line === undefined) return false;
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === "object" && value !== null && "timestamp" in value;
  } catch {
    return false;
  }
}

/** One trip's JSON text, the `index`th in the file, parsed and checked. */
function readArchivedTrip(text: string, index: number) {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, problem: `Trip ${index + 1}: is not valid JSON` } as const;
  }
  const parsed = archivedTrip.safeParse(value);
  return parsed.success
    ? ({ ok: true, trip: parsed.data } as const)
    : ({ ok: false, problem: problemOf(parsed.error, ["trips", index]) } as const);
}

/** A member's value, parsed, or undefined when the file has no such member or it is not JSON. */
function memberValue(members: ReadonlyMap<string, string>, key: string): unknown {
  const text = members.get(key);
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The refusal a file's `format` alone decides: legacy, or not an archive. Null for this format. */
function formatRefusal(members: ReadonlyMap<string, string>): ArchiveRefusal | null {
  const format = memberValue(members, "format");
  if (format === archiveFormat) return null;
  return format === legacyFormat ? { reason: "legacy" } : { reason: "not-an-archive" };
}

/** Stops the first pass once the file's format alone refuses it. */
class Refused extends Error {}

/** How the first pass ended: the file's trip count when every rule holds, or why not. */
type ArchiveCheck = { ok: true; trips: number } | { ok: false; refusal: ArchiveRefusal };

/**
 * The first import pass: reads the whole file a chunk at a time, awaiting `pause` after each so
 * the app stays responsive, and checks every rule without writing anything and without holding
 * more than one trip. Refuses a legacy archive or log, a newer schema version, anything else that
 * is not an archive, and an archive that breaks a rule, each with its reason. A failure to read
 * the file throws.
 */
export async function checkTripArchive(
  chunks: Iterable<string>,
  pause: () => Promise<void>,
): Promise<ArchiveCheck> {
  const members = new Map<string, string>();
  const ids = new Set<string>();
  let trips = 0;
  let problem: string | null = null;
  let opening = "";
  const scanner = scanArchive({
    member: (key, text) => {
      members.set(key, text);
      if (key === "format" && formatRefusal(members) !== null) throw new Refused();
    },
    trip: (text) => {
      const index = trips;
      trips += 1;
      if (problem !== null) return;
      const read = readArchivedTrip(text, index);
      if (!read.ok) problem = read.problem;
      else if (ids.has(read.trip.id)) problem = `Trip ${index + 1}, id: repeats another trip's id`;
      else ids.add(read.trip.id);
    },
  });
  let tripsSeen: boolean;
  try {
    for (const chunk of chunks) {
      if (opening.length < 4096) opening += chunk.slice(0, 4096);
      scanner.push(chunk);
      await pause();
    }
    tripsSeen = scanner.end();
  } catch (error) {
    if (error instanceof Refused)
      return { ok: false, refusal: formatRefusal(members) ?? { reason: "not-an-archive" } };
    if (!(error instanceof ArchiveShapeError)) throw error;
    const refusal = formatRefusal(members);
    if (refusal === null)
      return {
        ok: false,
        refusal: {
          reason: "malformed",
          problem: `The file is not complete JSON. ${error.message}`,
        },
      };
    return { ok: false, refusal: isLegacyLog(opening) ? { reason: "legacy" } : refusal };
  }
  const refusal = formatRefusal(members);
  if (refusal !== null) return { ok: false, refusal };
  const version = memberValue(members, "schemaVersion");
  if (typeof version === "number" && Number.isInteger(version) && version > archiveSchemaVersion)
    return { ok: false, refusal: { reason: "newer-version", version } };
  const fields = Object.fromEntries(
    [...members.keys()].map((key) => [key, memberValue(members, key)]),
  );
  const header = archiveHeaderSchema.safeParse(fields);
  const malformed = (text: string): ArchiveCheck => ({
    ok: false,
    refusal: { reason: "malformed", problem: text },
  });
  if (!header.success) return malformed(problemOf(header.error, []));
  if (!tripsSeen) return malformed("Trips: must be a list of trips");
  if (problem !== null) return malformed(problem);
  if (header.data.kind === "trip" && trips !== 1)
    return malformed(`Trips: a trip archive holds exactly one trip, not ${trips}`);
  return { ok: true, trips };
}

/**
 * The second import pass: the trips of a file `checkTripArchive` accepted, parsed one at a time as
 * the chunks are read, so only one trip is in memory. Throws if the file no longer reads as it did,
 * which rolls back the transaction the trips are written in.
 */
export function* archivedTrips(chunks: Iterable<string>): Generator<ArchivedTrip> {
  const ready: ArchivedTrip[] = [];
  const scanner = scanArchive({
    member: () => {},
    trip: (text) => {
      ready.push(archivedTrip.parse(JSON.parse(text)));
    },
  });
  for (const chunk of chunks) {
    scanner.push(chunk);
    yield* ready.splice(0);
  }
  scanner.end();
  yield* ready.splice(0);
}
