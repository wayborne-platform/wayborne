/// <reference types="node" />
/**
 * Writes fixtures/drives/synthetic-commute.json, a four-minute drive made up from a speed plan
 * and a simple gear model. Rerun it after changing the plan:
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/make-synthetic-drive.ts
 *
 * Scenarios assert the two plateaus exactly, so keep them unless you change the scenarios too:
 *   A, 28 to 60 s: 72 km/h (45 mph), 2000 rpm, throttle byte 51 (20.0%)
 *   B, 70 to 100 s: 100 km/h (62 mph), 2500 rpm, throttle byte 64 (25.1%)
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { DriveSample, DriveTimeline } from "../fixtures/drives/drive.ts";

/** One stretch of the plan: speed moves linearly from the previous stretch's end to `toKmh`. */
type Stretch = { untilSecond: number; toKmh: number; throttleByte: number; note: string };

const plan: readonly Stretch[] = [
  { untilSecond: 8, toKmh: 0, throttleByte: 0, note: "idle at the kerb" },
  { untilSecond: 28, toKmh: 72, throttleByte: 90, note: "gentle pull away, 3.6 km/h per s" },
  { untilSecond: 60, toKmh: 72, throttleByte: 51, note: "plateau A" },
  { untilSecond: 70, toKmh: 100, throttleByte: 115, note: "merge, 2.8 km/h per s" },
  { untilSecond: 100, toKmh: 100, throttleByte: 64, note: "plateau B" },
  { untilSecond: 104, toKmh: 40, throttleByte: 0, note: "hard brake, 15 km/h per s (9.3 mph/s)" },
  { untilSecond: 140, toKmh: 40, throttleByte: 38, note: "city stretch" },
  {
    untilSecond: 143,
    toKmh: 80,
    throttleByte: 230,
    note: "hard acceleration, 13.3 km/h per s (8.3 mph/s)",
  },
  { untilSecond: 150, toKmh: 132, throttleByte: 160, note: "on to the motorway" },
  { untilSecond: 185, toKmh: 132, throttleByte: 80, note: "over 80 mph" },
  { untilSecond: 210, toKmh: 0, throttleByte: 0, note: "gentle stop, 5.3 km/h per s" },
  { untilSecond: 240, toKmh: 0, throttleByte: 0, note: "idle, engine on" },
];

/** Engine rpm per km/h in each gear, and the top speed of that gear. Fourth is set so 72 km/h is 2000 rpm. */
const gears = [
  { upToKmh: 20, rpmPerKmh: 100 },
  { upToKmh: 40, rpmPerKmh: 55 },
  { upToKmh: 65, rpmPerKmh: 37 },
  { upToKmh: 90, rpmPerKmh: 2000 / 72 },
  { upToKmh: 255, rpmPerKmh: 25 },
];
const idleRpm = 750;

function rpmAt(speedKmh: number) {
  const gear = gears.find(({ upToKmh }) => speedKmh <= upToKmh);
  if (!gear) throw new Error(`No gear covers ${speedKmh} km/h.`);
  const rpm = Math.max(idleRpm, speedKmh * gear.rpmPerKmh);
  return Math.round(rpm * 4) / 4;
}

const samples: DriveSample[] = [];
let fromKmh = 0;
let fromSecond = 0;
for (const stretch of plan) {
  for (let second = fromSecond; second < stretch.untilSecond; second += 1) {
    const progress = (second + 1 - fromSecond) / (stretch.untilSecond - fromSecond);
    const speedKmh = Math.round(fromKmh + (stretch.toKmh - fromKmh) * progress);
    samples.push({
      speedKmh,
      rpm: rpmAt(speedKmh),
      throttlePercent: Math.round((stretch.throttleByte * 1000) / 255) / 10,
    });
  }
  fromKmh = stretch.toKmh;
  fromSecond = stretch.untilSecond;
}

const drive = { intervalMs: 1_000, samples } satisfies DriveTimeline;
const file = path.resolve(import.meta.dirname, "../fixtures/drives/synthetic-commute.json");
await writeFile(file, `${JSON.stringify(drive, null, 2)}\n`);
console.log(`wrote ${samples.length} samples to ${path.relative(process.cwd(), file)}`);
