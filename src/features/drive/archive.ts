import { z } from "zod";
import { isPostedMph, type PostedMph } from "@/features/location";
import { isTurningForce, type PhoneEventKind, type TurningForce } from "@/features/score";
import { type ClockTime, isClockTime } from "@/lib/clock";
import { isTripId, type TripId } from "./lifecycle";

/*
 * The trip archive: this app's portable file for one trip or the whole history. This schema is
 * the format's specification. The exporter builds `TripArchive` values and the importer parses
 * files with `readTripArchive`, so the shape is written once, here.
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

/** What every archive starts with. */
const header = {
  format: z.literal(archiveFormat),
  schemaVersion: z.literal(archiveSchemaVersion),
  /** When the file was written, as an ISO 8601 UTC time. */
  exportedAt: z.iso.datetime(),
  /** The version of the app that wrote it, or null when the app did not know its own. */
  appVersion: z.string().nullable(),
};

/** A whole archive: `trip` holds exactly one trip, `history` any number with distinct ids. */
const tripArchive = z
  .discriminatedUnion("kind", [
    z.object({ ...header, kind: z.literal("trip"), trips: z.tuple([archivedTrip]) }),
    z.object({ ...header, kind: z.literal("history"), trips: z.array(archivedTrip) }),
  ])
  .superRefine((archive, context) => {
    const seen = new Set<string>();
    archive.trips.forEach((trip, index) => {
      if (seen.has(trip.id))
        context.addIssue({
          code: "custom",
          path: ["trips", index, "id"],
          message: "repeats another trip's id",
        });
      seen.add(trip.id);
    });
  });

/** A trip archive as the exporter builds it and the importer reads it. */
export type TripArchive = z.infer<typeof tripArchive>;
/** One trip in an archive. */
export type ArchivedTrip = z.infer<typeof archivedTrip>;

/** Why a file was not imported. Each reason has its own message for the driver. */
export type ArchiveRefusal =
  | { reason: "not-an-archive" }
  | { reason: "legacy" }
  | { reason: "newer-version"; version: number }
  /** `problem` names where and what, for example "Trip 2, sample 14, speedKmh: ...". */
  | { reason: "malformed"; problem: string };

/** Everything in an archive but its trips. */
export type ArchiveHeader = Omit<TripArchive, "trips">;

/** The header of an archive of `kind` written now by this app. */
export function archiveHeader(kind: TripArchive["kind"], appVersion: string | null): ArchiveHeader {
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

/** Whether text is a legacy JSON Lines trip log: lines that each hold one object. */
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

const archiveIdentity = z.object({ format: z.unknown(), schemaVersion: z.unknown() });

/**
 * Parses a file's text as a trip archive, checking all of it before anything is written. A legacy
 * archive or log, a newer schema version, anything else that is not an archive, and an archive
 * that breaks a rule are each refused with their reason.
 */
export function readTripArchive(
  text: string,
): { ok: true; archive: TripArchive } | { ok: false; refusal: ArchiveRefusal } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return {
      ok: false,
      refusal: isLegacyLog(text) ? { reason: "legacy" } : { reason: "not-an-archive" },
    };
  }
  const identity = archiveIdentity.safeParse(value);
  if (!identity.success) return { ok: false, refusal: { reason: "not-an-archive" } };
  const { format, schemaVersion } = identity.data;
  if (format === legacyFormat) return { ok: false, refusal: { reason: "legacy" } };
  if (format !== archiveFormat) return { ok: false, refusal: { reason: "not-an-archive" } };
  if (
    typeof schemaVersion === "number" &&
    Number.isInteger(schemaVersion) &&
    schemaVersion > archiveSchemaVersion
  )
    return { ok: false, refusal: { reason: "newer-version", version: schemaVersion } };
  const parsed = tripArchive.safeParse(value);
  if (parsed.success) return { ok: true, archive: parsed.data };
  const [issue] = parsed.error.issues;
  const problem = issue
    ? `${placeOf(issue.path) || "The archive"}: ${issue.message}`
    : "Unknown problem";
  return { ok: false, refusal: { reason: "malformed", problem } };
}
