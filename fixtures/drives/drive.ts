/**
 * One drive as the car reported it: a sample every `intervalMs` from the start, in ECU units.
 * `speedKmh` is PID 0D's byte, `rpm` is PID 0C's value (a multiple of 0.25), and `throttlePercent`
 * is PID 11 rounded to one decimal, which re-encodes to the same byte. The replay holds each sample
 * until the next one, and the car stops answering after the last.
 */
export type DriveTimeline = {
  intervalMs: number;
  samples: readonly DriveSample[];
};

/** What the car reported at one moment. */
export type DriveSample = { speedKmh: number; rpm: number; throttlePercent: number };

/** Where a drive came from, so nobody mistakes a generated drive for a real one. */
export type DriveOrigin =
  | { kind: "synthetic"; madeWith: string; notes: string }
  | { kind: "recorded"; vehicle: string; recordedOn: string; notes: string };
