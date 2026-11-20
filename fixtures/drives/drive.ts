/**
 * One drive as the car reported it: a sample every `intervalMs` from the start, in ECU units.
 * `speedKmh` is PID 0D's byte, `rpm` is PID 0C's value (a multiple of 0.25), and `throttlePercent`
 * is PID 11 rounded to one decimal, which re-encodes to the same byte. The replay holds each sample
 * until the next one, and the car stops answering after the last. `route`, when present, is where
 * the phone was, and `postedLimits` the limits a lookup finds along it. `motion` is what the
 * phone's motion sensor read, and `lifecycle` named scripts of this app's lifecycle a replay can
 * pick, such as leaving the app while moving.
 */
export type DriveTimeline = {
  intervalMs: number;
  samples: readonly DriveSample[];
  route?: DriveRoute;
  postedLimits?: readonly PostedLimitStretch[];
  motion?: readonly MotionStretch[];
  lifecycle?: Readonly<Record<string, readonly LifecycleStep[]>>;
};

/**
 * The phone's acceleration on its x and y axes, gravity removed, in m/s², from drive second
 * `fromSecond` (included) to `untilSecond` (excluded). Stretches are in order and do not overlap;
 * outside them the phone reads 0 on both, at rest in its mount.
 */
export type MotionStretch = { fromSecond: number; untilSecond: number; x: number; y: number };

/**
 * One lifecycle change at a drive second: `left` the app, `returned` to it, or `opened` it cold.
 * A string, as JSON imports type it; the replay refuses any other word.
 */
export type LifecycleStep = { second: number; transition: string };

/**
 * The posted limit along route positions `fromPosition` to `toPosition`, both included, in mph, or
 * null where no limit is known. Stretches are in route order and cover every position.
 */
export type PostedLimitStretch = { fromPosition: number; toPosition: number; mph: number | null };

/** A latitude and longitude in decimal degrees. */
export type DrivePoint = { latitude: number; longitude: number };

/**
 * Where the drive went. `positions[i]` is where the car was at the start of sample i, one per
 * sample, so the distance between two positions is what the speeds between them imply. `places`
 * are the names a geocoder gives near the route.
 */
export type DriveRoute = {
  positions: readonly DrivePoint[];
  places: readonly (DrivePoint & { name: string })[];
};

/** What the car reported at one moment. */
export type DriveSample = { speedKmh: number; rpm: number; throttlePercent: number };

/** Where a drive came from, so nobody mistakes a generated drive for a real one. */
export type DriveOrigin =
  | { kind: "synthetic"; madeWith: string; notes: string }
  | { kind: "recorded"; vehicle: string; recordedOn: string; notes: string };
