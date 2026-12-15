// The rows a trip holds on the phone, column for column as storage.ts writes them
// (src/features/drive/storage.ts: `sample` and `trip_event` tables, insertSample, insertEvent).
// Everything the codec encodes and everything scoring reads comes from these two arrays.

/** One `sample` row. `rpm` and `throttlePercent` are stored but never scored. */
export type SampleRow = {
  at: number;
  speedKmh: number;
  rpm: number;
  throttlePercent: number;
  /** Both null, or both numbers. */
  latitude: number | null;
  longitude: number | null;
  /** Null when there is no position, and on samples from before fix times were stored. */
  fixAt: number | null;
  /** 5 to 85 in steps of 5, or null. */
  speedLimitMph: number | null;
  /** Rounded to 0.001 by toTurningForce, or null before the first motion reading. */
  turningForce: number | null;
};

export const eventKinds = [
  "unsafe-turn",
  "opened-while-driving",
  "left-the-app",
  "returned-to-the-app",
] as const;
export type EventKind = (typeof eventKinds)[number];

/** One `trip_event` row. An unsafe turn has a force and no position; the others the reverse. */
export type EventRow = {
  at: number;
  kind: EventKind;
  turningForce: number | null;
  latitude: number | null;
  longitude: number | null;
};

/** What a trip's file holds, plus the trip-row fields scoring needs. */
export type TripRows = {
  samples: SampleRow[];
  events: EventRow[];
  utcOffsetMinutes: number | null;
};
