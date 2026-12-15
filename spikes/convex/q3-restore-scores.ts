// Q3. A restored trip scores the same. Run: pnpm q3
//
// Each trip is encoded, decoded and scored again with the app's scoreTrip (lib/score.ts). Two
// comparisons, both exact (Object.is on every leaf):
//   stored  the trip_score columns storage.ts writes: distance, score, event count, speeding
//           events, six sub-scores, speeding seconds, phone pickups, five habits
//   full    the whole scoreTrip result, including marker positions, metrics and coaching
// Forms:
//   lossless   the codec as built: positions kept exactly (float64 columns for raw doubles)
//   lossy N    positions rounded to N decimal places at upload, the plan's draft 3 approach
//   phone q6   the phone rounds positions to 6 places when it records them, then the codec is
//              lossless on what it stored (compared with the phone's own score of those rows)
import { decodeTrip, encodeTrip, quantisePositions } from "./lib/codec.ts";
import { fixtureTrip, generatedTrip, random } from "./lib/drives.ts";
import type { SampleRow, TripRows } from "./lib/rows.ts";
import { differences, scoreRows } from "./lib/score.ts";

const feet = 0.3048;

/**
 * A drive built to sit on a position threshold: one sample a second, each `stepFeet` (plus a
 * jitter of at most `jitterMm`) from the one before, in a random heading. `speeds` sets the speed
 * pattern (km/h) so the pins land where the threshold under test applies.
 */
function edgeTrip(name: string, stepFeet: number, jitterMm: number, speeds: (i: number) => number, turning: number | null, seed: number, count = 400): [string, TripRows] {
  const rand = random(seed);
  let lat = 40.75;
  let lon = -73.99;
  const start = Date.UTC(2026, 10, 4, 15, 0, 0);
  const samples: SampleRow[] = [];
  for (let i = 0; i < count; i += 1) {
    samples.push({
      at: start + i * 1000,
      speedKmh: speeds(i),
      rpm: 2000,
      throttlePercent: (51 * 100) / 255,
      latitude: lat,
      longitude: lon,
      fixAt: start + i * 1000,
      speedLimitMph: 45,
      turningForce: turning,
    });
    const metres = stepFeet * feet + ((rand() - 0.5) * 2 * jitterMm) / 1000;
    const heading = rand() * Math.PI * 2;
    lat += (Math.cos(heading) * metres) / 111_195;
    lon += (Math.sin(heading) * metres) / (111_195 * Math.cos((lat * Math.PI) / 180));
  }
  return [name, { samples, events: [], utcOffsetMinutes: -300 }];
}

/** A straight drive whose length sits 1 mm under 0.25 mi, where tripDistance rounds to 0.1 mi. */
function distanceEdge(): [string, TripRows] {
  const total = 0.25 * 1609.34 - 0.001;
  const count = 60;
  const start = Date.UTC(2026, 10, 4, 15, 0, 0);
  const samples: SampleRow[] = Array.from({ length: count }, (_, i) => ({
    at: start + i * 1000,
    speedKmh: 40,
    rpm: 1500,
    throttlePercent: 20,
    latitude: 40.75 + ((total / (count - 1)) * i) / 111_194.92664455873,
    longitude: -73.99,
    fixAt: null,
    speedLimitMph: null,
    turningForce: null,
  }));
  return ["distance at 0.25 mi - 1 mm", { samples, events: [], utcOffsetMinutes: -300 }];
}

const cases: [string, TripRows][] = [
  ["fixture", fixtureTrip()],
  ["generated 1 h", generatedTrip(1, 1)],
  ["generated 2 h", generatedTrip(2, 2)],
  ["generated 8 h", generatedTrip(8, 8)],
  // Speeding pins cluster within 50 ft (events.ts:236).
  edgeTrip("speeding pins 50 ft apart, +-5 mm", 50, 5, () => 100, 0, 11),
  // Braking pins cluster within 75 ft (events.ts:255); speeds alternate so every other sample brakes.
  edgeTrip("braking pins 75 ft apart, +-5 mm", 37.5, 2.5, (i) => (i % 2 === 0 ? 100 : 85), 0, 12),
  // Unsafe-turning pins cluster within 30 ft (events.ts:161).
  edgeTrip("turning pins 30 ft apart, +-5 mm", 30, 5, () => 30, 4.5, 13),
  // Combined markers join within 100 ft (events.ts:271).
  edgeTrip("markers 100 ft apart, +-5 mm", 100, 5, () => 100, 0, 14),
  distanceEdge(),
];
// 20 ordinary half-hour drives, to see how often rounding matters off the edges.
for (let seed = 100; seed < 120; seed += 1) cases.push([`generated 30 min #${seed}`, generatedTrip(0.5, seed)]);

type Outcome = { stored: number; full: number; first?: string };
function compare(original: TripRows, restored: TripRows): Outcome {
  const a = scoreRows(original);
  const b = scoreRows(restored);
  const stored = differences(a.stored, b.stored);
  const full = differences(a.full, b.full);
  return { stored: stored.length, full: full.length, first: stored[0] ?? full[0] };
}
const restore = (rows: TripRows, options?: Parameters<typeof encodeTrip>[1]): TripRows => ({
  ...rows,
  ...decodeTrip(encodeTrip(rows, options)),
});

const forms: [string, (rows: TripRows) => [TripRows, TripRows]][] = [
  ["lossless", (rows) => [rows, restore(rows)]],
  ["lossy 5", (rows) => [rows, restore(rows, { lossyPositionDigits: 5 })]],
  ["lossy 6", (rows) => [rows, restore(rows, { lossyPositionDigits: 6 })]],
  ["lossy 7", (rows) => [rows, restore(rows, { lossyPositionDigits: 7 })]],
  ["lossy 9", (rows) => [rows, restore(rows, { lossyPositionDigits: 9 })]],
  ["phone q6", (rows) => {
    const phone = quantisePositions(rows, 6);
    return [phone, restore(phone)];
  }],
];

const tally = new Map<string, { storedMismatch: number; fullMismatch: number }>();
for (const [name, rows] of cases) {
  const parts: string[] = [];
  for (const [form, run] of forms) {
    const outcome = compare(...run(rows));
    const t = tally.get(form) ?? { storedMismatch: 0, fullMismatch: 0 };
    if (outcome.stored > 0) t.storedMismatch += 1;
    if (outcome.full > 0) t.fullMismatch += 1;
    tally.set(form, t);
    parts.push(outcome.stored === 0 && outcome.full === 0 ? `${form} same` : `${form} DIFFERS (stored ${outcome.stored}, full ${outcome.full}; ${outcome.first})`);
  }
  const { stored } = scoreRows(rows);
  console.log(`${name} [score ${stored.score}, events ${stored.eventCount}, speeding ${stored.speedingEvents}, ${stored.distanceMiles} mi]`);
  for (const part of parts) console.log(`  ${part}`);
}
console.log(`\nTrips with any difference, of ${cases.length}:`);
for (const [form, t] of tally) console.log(`  ${form}: stored facts ${t.storedMismatch}, full result ${t.fullMismatch}`);
