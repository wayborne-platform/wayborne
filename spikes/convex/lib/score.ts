// Scores stored rows with the app's real scoring code. Run under `--import ./lib/register.mjs`.
//
// storage.ts cannot be imported under Node: its first line imports expo-sqlite. Its `scoringOf`
// (storage.ts:448-475) is not exported either. `inputOf` below is that function line for line,
// over the same row shapes, so the path from rows to score is the app's own: speedInMph, toMph,
// toPosition, tripDistance, scoreTrip and storedFactsOf are all imported, not copied.
import { speedInMph } from "../../../src/features/adapter/obd.ts";
import { toPosition, tripDistance } from "../../../src/features/location/geo.ts";
import {
  defaultSpeedingThreshold,
  type Mph,
  scoreTrip,
  storedFactsOf,
  toMph,
  type ScoringInput,
  type TripScore,
} from "@/features/score";
import type { TripRows } from "./rows.ts";

function positionOf(latitude: number | null, longitude: number | null) {
  if (latitude === null || longitude === null) return null;
  const position = toPosition(latitude, longitude);
  if (position === null) throw new Error("Not a position.");
  return position;
}

/** storage.ts scoringOf, fed from rows as storage.ts readSamples parses them. */
export function inputOf(rows: TripRows, threshold: Mph = defaultSpeedingThreshold) {
  const samples = rows.samples.map((row) => ({
    at: row.at as ScoringInput["samples"][number]["at"],
    speed: toMph(speedInMph({ kmh: row.speedKmh })),
    speedLimit: row.speedLimitMph === null ? null : toMph(row.speedLimitMph),
    position: positionOf(row.latitude, row.longitude),
    fixAt: row.fixAt as ScoringInput["samples"][number]["fixAt"],
    turning: row.turningForce as ScoringInput["samples"][number]["turning"],
  }));
  const input = {
    samples,
    turns: rows.events.flatMap((event) =>
      event.kind === "unsafe-turn"
        ? [{ at: event.at, force: event.turningForce }] as ScoringInput["turns"]
        : [],
    ),
    phoneEvents: rows.events.flatMap((event) =>
      event.kind === "unsafe-turn"
        ? []
        : ([
            { at: event.at, kind: event.kind, position: positionOf(event.latitude, event.longitude) },
          ] as ScoringInput["phoneEvents"]),
    ),
    utcOffsetMinutes: rows.utcOffsetMinutes,
    speedingThreshold: threshold,
  } satisfies ScoringInput;
  const positions = samples.flatMap(({ position }) => position ?? []);
  return { input, distance: tripDistance(positions) };
}

/**
 * The columns storage.ts storeFacts writes to `trip_score` (storage.ts:562-599), and the full
 * scoreTrip result for a stricter comparison.
 */
export function scoreRows(rows: TripRows, threshold?: Mph) {
  const { input, distance } = inputOf(rows, threshold);
  const tripScore: TripScore = scoreTrip(input);
  const facts = tripScore.kind === "scored" ? storedFactsOf(tripScore) : null;
  const stored = {
    distanceMiles: distance,
    score: facts?.score ?? null,
    eventCount: tripScore.kind === "scored" ? tripScore.events.count : null,
    speedingEvents: tripScore.kind === "scored" ? tripScore.events.speedingEvents : null,
    subScores: facts?.subScores ?? null,
    speedingSeconds: facts?.speedingSeconds ?? null,
    phonePickups: facts?.phonePickups ?? null,
    habits: facts?.habits ?? null,
  };
  return { stored, full: tripScore };
}

/** Paths where two values differ, compared exactly (Object.is on every leaf). */
export function differences(left: unknown, right: unknown, at = "$"): string[] {
  if (Object.is(left, right)) return [];
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null)
    return [`${at}: ${JSON.stringify(left)} vs ${JSON.stringify(right)}`];
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].flatMap((key) =>
    differences(
      (left as Record<string, unknown>)[key],
      (right as Record<string, unknown>)[key],
      `${at}.${key}`,
    ),
  );
}
