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
 *
 * The route integrates the same speeds along a polyline of great-circle legs that bends only at
 * whole seconds, so the haversine distance between any two positions on one leg is exactly the
 * distance the speeds imply, and the sum over consecutive positions is the whole drive's.
 *
 * Posted limits follow the route by position (position i is where sample i starts). Scenarios
 * assert them, so keep them unless you change the scenarios too:
 *   positions 0 to 59: 45 mph, so plateau A (44.7 mph) is at the limit
 *   positions 60 to 103: 50 mph, so plateau B (62.1 mph) is 12 mph over it
 *   positions 104 to 239: no known limit (the city stretch, the motorway and the stop)
 *
 * Motion and lifecycle sit apart from the telemetry, route and limits, and scenarios assert them:
 *   motion: three crossings of the 4 unsafe-turning threshold where the car is slow, so every pin
 *   of one crossing lands within the 30 ft turning cluster: one at 10 s on the pull-away
 *   (11 km/h), and a pair at 205 and 205.8 s on the stop (21 and 16 km/h) that cluster into one
 *   turn. Each lasts under a second, and nothing else is near either spot.
 *   lifecycle scripts, each at half seconds so no step ties with a sample or a fix:
 *     left-while-moving: leave at 40.5 s (72 km/h), return at 125.5 s (40 km/h), far from every
 *       other event and 85 s apart, past the 30 s debounce
 *     left-while-stopped: leave at 225.5 s and return at 232.5 s, both while idle
 *     opened-while-moving: a cold launch at 125.5 s (40 km/h)
 *     opened-at-the-brake: a cold launch at 102.5 s, during the hard brake, so its
 *       event takes the brake's fix and the trip map shows both on one combined pin
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  DrivePoint,
  DriveRoute,
  DriveSample,
  DriveTimeline,
  LifecycleStep,
  MotionStretch,
  PostedLimitStretch,
} from "../fixtures/drives/drive.ts";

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

/** Where the drive starts, and the bearing (degrees from north) driven from each second on. */
const origin: DrivePoint = { latitude: 37.8044, longitude: -122.2712 };
const legs = [
  { fromSecond: 0, bearing: 20 },
  { fromSecond: 60, bearing: 75 },
  { fromSecond: 104, bearing: 40 },
  { fromSecond: 150, bearing: 350 },
];
/** The earth radius the app's haversine uses (src/features/location/geo.ts). */
const earthRadius = 6_371_000;

/** The point `metres` along the great circle that leaves `from` on `bearing`. */
function destination(from: DrivePoint, bearing: number, metres: number): DrivePoint {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const degrees = (value: number) => (value * 180) / Math.PI;
  const angle = metres / earthRadius;
  const latitude = radians(from.latitude);
  const heading = radians(bearing);
  const toLatitude = Math.asin(
    Math.sin(latitude) * Math.cos(angle) + Math.cos(latitude) * Math.sin(angle) * Math.cos(heading),
  );
  const toLongitude =
    radians(from.longitude) +
    Math.atan2(
      Math.sin(heading) * Math.sin(angle) * Math.cos(latitude),
      Math.cos(angle) - Math.sin(latitude) * Math.sin(toLatitude),
    );
  return { latitude: degrees(toLatitude), longitude: degrees(toLongitude) };
}

/** Seven decimals, about 1 cm. */
const rounded = ({ latitude, longitude }: DrivePoint): DrivePoint => ({
  latitude: Math.round(latitude * 1e7) / 1e7,
  longitude: Math.round(longitude * 1e7) / 1e7,
});

const positions: DrivePoint[] = [];
let legStart = origin;
let legStartMetres = 0;
let bearing = 0;
let travelled = 0;
for (const [second, sample] of samples.entries()) {
  const turn = legs.find(({ fromSecond }) => fromSecond === second);
  if (turn) {
    legStart = destination(legStart, bearing, travelled - legStartMetres);
    legStartMetres = travelled;
    bearing = turn.bearing;
  }
  positions.push(rounded(destination(legStart, bearing, travelled - legStartMetres)));
  travelled += (sample.speedKmh * 1000) / 3600;
}

const first = positions[0];
const last = positions.at(-1);
if (!first || !last) throw new Error("The drive has no samples.");
const route = {
  positions,
  places: [
    { name: "Maple Street", ...first },
    { name: "Harbor Road", ...last },
  ],
} satisfies DriveRoute;

const postedLimits = [
  { fromPosition: 0, toPosition: 59, mph: 45 },
  { fromPosition: 60, toPosition: 103, mph: 50 },
  { fromPosition: 104, toPosition: positions.length - 1, mph: null },
] satisfies PostedLimitStretch[];

const motion = [
  { fromSecond: 10, untilSecond: 10.5, x: -4.62, y: 1.1 },
  { fromSecond: 205, untilSecond: 205.4, x: 0.4, y: 5.18 },
  { fromSecond: 205.8, untilSecond: 206.3, x: 4.41, y: -0.6 },
] satisfies MotionStretch[];

const lifecycle = {
  "left-while-moving": [
    { second: 40.5, transition: "left" },
    { second: 125.5, transition: "returned" },
  ],
  "left-while-stopped": [
    { second: 225.5, transition: "left" },
    { second: 232.5, transition: "returned" },
  ],
  "opened-while-moving": [{ second: 125.5, transition: "opened" }],
  "opened-at-the-brake": [{ second: 102.5, transition: "opened" }],
} satisfies Record<string, (LifecycleStep & { transition: "left" | "returned" | "opened" })[]>;

const drive = {
  intervalMs: 1_000,
  samples,
  route,
  postedLimits,
  motion,
  lifecycle,
} satisfies DriveTimeline;
const file = path.resolve(import.meta.dirname, "../fixtures/drives/synthetic-commute.json");
await writeFile(file, `${JSON.stringify(drive, null, 2)}\n`);
console.log(
  `wrote ${samples.length} samples and ${positions.length} positions (${Math.round(travelled)} m) to ${path.relative(process.cwd(), file)}`,
);
