// Trips as the phone would store them, made by feeding readings through the app's real lifecycle
// (`decide` in src/features/drive/lifecycle.ts), so the rule that a zero speed right after a
// written zero speed is not written applies exactly as on the phone.
import { readFileSync } from "node:fs";
import path from "node:path";
import { decide, type TripId, type TripState } from "@/features/drive/lifecycle";
import { toTurningForce } from "@/features/score";
import type { EventKind, EventRow, SampleRow, TripRows } from "./rows.ts";

const repo = path.resolve(import.meta.dirname, "../../..");

/** One reading and what the recorder paired with it, before the lifecycle decides to write it. */
type Located = Omit<SampleRow, "latitude" | "longitude"> & {
  position: { latitude: number; longitude: number } | null;
};

/** Runs readings through `decide` and returns the sample rows it writes. */
function recorded(readings: readonly Located[]): SampleRow[] {
  let state: TripState = { status: "idle" };
  const rows: SampleRow[] = [];
  const mint = () => "0".repeat(32) as TripId;
  for (const reading of readings) {
    const decision = decide(
      state,
      {
        type: "reading",
        adapter: "spike",
        reading: {
          speed: { kmh: reading.speedKmh },
          rpm: reading.rpm,
          throttlePercent: reading.throttlePercent,
          receivedAt: reading.at as never,
        },
        position: reading.position as never,
        fixAt: (reading.position === null ? null : reading.fixAt) as never,
        speedLimit: reading.speedLimitMph as never,
        turning: reading.turningForce as never,
      },
      mint,
    );
    state = decision.state;
    for (const write of decision.writes) {
      const sample = write.kind === "start" || write.kind === "record" ? write.sample : null;
      if (!sample) continue;
      rows.push({
        at: sample.at,
        speedKmh: sample.speedKmh,
        rpm: sample.rpm,
        throttlePercent: sample.throttlePercent,
        latitude: sample.position?.latitude ?? null,
        longitude: sample.position?.longitude ?? null,
        // insertSample stores fix_at only with a position (storage.ts:740).
        fixAt: sample.position === null ? null : sample.fixAt,
        speedLimitMph: sample.speedLimit,
        turningForce: sample.turning,
      });
    }
  }
  return rows;
}

type Fixture = {
  intervalMs: number;
  samples: { speedKmh: number; rpm: number; throttlePercent: number }[];
  route: { positions: { latitude: number; longitude: number }[] };
  postedLimits: { fromPosition: number; toPosition: number; mph: number | null }[];
  motion: { fromSecond: number; untilSecond: number; x: number; y: number }[];
  lifecycle: Record<string, { second: number; transition: string }[]>;
};

/**
 * fixtures/drives/synthetic-commute.json as the phone stores it: one sample a second, the route
 * position and posted limit of each, the motion stretch's turning force (0 at rest), an
 * unsafe-turn record at each unsafe stretch's start, and the `left-while-moving` and
 * `opened-at-the-brake` phone events at their route positions. The fix is taken 300 ms before
 * each reading. Starts 2026-11-02 08:00 local (UTC-5), a weekday rush hour.
 */
export function fixtureTrip(): TripRows {
  const drive = JSON.parse(
    readFileSync(path.join(repo, "fixtures/drives/synthetic-commute.json"), "utf8"),
  ) as Fixture;
  const start = Date.UTC(2026, 10, 2, 13, 0, 0);
  const forceAt = (second: number) => {
    const stretch = drive.motion.find((m) => second >= m.fromSecond && second < m.untilSecond);
    return toTurningForce(stretch?.x ?? 0, stretch?.y ?? 0);
  };
  const limitAt = (index: number) =>
    drive.postedLimits.find((s) => index >= s.fromPosition && index <= s.toPosition)?.mph ?? null;
  const readings = drive.samples.map((sample, index): Located => {
    const at = start + index * drive.intervalMs;
    return {
      at,
      ...sample,
      // The fixture keeps throttle to one decimal; the replay sends the PID 11 byte and the app
      // stores byte * 100 / 255 (obd.ts:105), so that is the value on the phone.
      throttlePercent: (Math.round((sample.throttlePercent * 255) / 100) * 100) / 255,
      position: drive.route.positions[index] ?? null,
      fixAt: at - 300,
      speedLimitMph: limitAt(index),
      turningForce: forceAt(index),
    };
  });
  const events: EventRow[] = [];
  for (const stretch of drive.motion) {
    const force = toTurningForce(stretch.x, stretch.y);
    if (force > 4) events.push({ at: start + stretch.fromSecond * 1000, kind: "unsafe-turn", turningForce: force, latitude: null, longitude: null });
  }
  const kindOf: Record<string, EventKind> = {
    left: "left-the-app",
    returned: "returned-to-the-app",
    opened: "opened-while-driving",
  };
  for (const step of [...drive.lifecycle["left-while-moving"]!, ...drive.lifecycle["opened-at-the-brake"]!]) {
    const position = drive.route.positions[Math.floor(step.second)] ?? null;
    events.push({ at: start + step.second * 1000, kind: kindOf[step.transition]!, turningForce: null, latitude: position?.latitude ?? null, longitude: position?.longitude ?? null });
  }
  events.sort((a, b) => a.at - b.at);
  return { samples: recorded(readings), events, utcOffsetMinutes: -300 };
}

/** A small deterministic random source, so every run builds the same drives. */
export function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A generated drive of `hours`, at one reading a second with realistic noise:
 * - speed follows legs of a target speed (city 25 to 45 mph, highway 55 to 75, with a few runs
 *   over 80), easing at 1 to 3 mph/s, with a hard brake or launch now and then;
 * - stops of 20 to 120 s at zero speed (the lifecycle drops the repeated zeros);
 * - reading times jitter by up to 60 ms, and the adapter stalls 2 to 8 s about every 10 minutes;
 * - GPS: the true track turns slowly; each fix adds correlated noise of a few metres; the fix is
 *   0 to 900 ms old; tunnels of 30 to 120 s have no fix, and so no position or fix time;
 * - posted limits change by leg, unknown on about a fifth of legs;
 * - turning force is noisy 0 to 2.5 with a rare spike over 4, null for the first seconds;
 * - unsafe-turn records with each spike, and a handful of phone events, some without a fix.
 */
export function generatedTrip(hours: number, seed: number): TripRows {
  const rand = random(seed);
  const total = Math.round(hours * 3600);
  const start = Date.UTC(2026, 10, 3, 22, 10, 0);
  let lat = 40.70 + rand() * 0.1;
  let lon = -74.0 + rand() * 0.1;
  let heading = rand() * Math.PI * 2;
  let noiseN = 0;
  let noiseE = 0;
  let speedMph = 0;
  let target = 30;
  let limit: number | null = 35;
  let legLeft = 0;
  let stopLeft = 0;
  let tunnelLeft = 0;
  let clock = start;
  const readings: Located[] = [];
  const events: EventRow[] = [];
  for (let second = 0; second < total; second += 1) {
    if (legLeft <= 0) {
      legLeft = 60 + Math.floor(rand() * 400);
      const highway = rand() < 0.4;
      target = highway ? 55 + rand() * 20 : 25 + rand() * 20;
      if (highway && rand() < 0.1) target = 82 + rand() * 6;
      limit = rand() < 0.2 ? null : Math.min(85, Math.max(5, Math.round((target - 3 + rand() * 6) / 5) * 5));
      if (!highway && rand() < 0.5) stopLeft = 20 + Math.floor(rand() * 100);
    }
    legLeft -= 1;
    const wanted = stopLeft > 0 ? 0 : target;
    if (stopLeft > 0 && speedMph === 0) stopLeft -= 1;
    const harsh = rand() < 0.002;
    const step = harsh ? 9 : 1 + rand() * 2;
    speedMph = speedMph < wanted ? Math.min(wanted, speedMph + step) : Math.max(wanted, speedMph - step);
    // Advance the true track by the speed, turning slowly.
    heading += (rand() - 0.5) * 0.05;
    const metres = speedMph * 0.44704;
    lat += (Math.cos(heading) * metres) / 111_320;
    lon += (Math.sin(heading) * metres) / (111_320 * Math.cos((lat * Math.PI) / 180));
    noiseN = noiseN * 0.9 + (rand() - 0.5) * 1.5;
    noiseE = noiseE * 0.9 + (rand() - 0.5) * 1.5;
    if (tunnelLeft <= 0 && rand() < 1 / 2400) tunnelLeft = 30 + Math.floor(rand() * 90);
    const inTunnel = tunnelLeft > 0;
    if (inTunnel) tunnelLeft -= 1;
    // Adapter stall: the next reading arrives late.
    clock += 1000 + Math.round((rand() - 0.5) * 120) + (rand() < 1 / 600 ? 2000 + Math.floor(rand() * 6000) : 0);
    const position = inTunnel
      ? null
      : {
          latitude: lat + noiseN / 111_320,
          longitude: lon + noiseE / (111_320 * Math.cos((lat * Math.PI) / 180)),
        };
    const spike = rand() < 0.001;
    const turning =
      second < 3 ? null : toTurningForce(spike ? 4 + rand() * 3 : rand() * 2.5, rand() * 1.5);
    if (spike && turning !== null)
      events.push({ at: clock + 40, kind: "unsafe-turn", turningForce: turning, latitude: null, longitude: null });
    if (rand() < 1 / 1500) {
      const kinds: EventKind[] = ["left-the-app", "returned-to-the-app", "opened-while-driving"];
      events.push({
        at: clock + 500,
        kind: kinds[Math.floor(rand() * kinds.length)]!,
        turningForce: null,
        latitude: position && rand() < 0.7 ? position.latitude : null,
        longitude: null,
      });
      const last = events.at(-1)!;
      last.longitude = last.latitude === null ? null : position!.longitude;
    }
    const kmh = Math.round(speedMph / 0.621371);
    const rpmBytes = Math.round((700 + speedMph * 35 + rand() * 200) * 4);
    readings.push({
      at: clock,
      speedKmh: kmh,
      // PID 0C is (256a + b) / 4, PID 11 is a * 100 / 255 (src/features/adapter/obd.ts:102,105).
      rpm: rpmBytes / 4,
      throttlePercent: (Math.min(255, Math.round(kmh === 0 ? 0 : 20 + rand() * 60)) * 100) / 255,
      position,
      fixAt: position === null ? null : clock - Math.floor(rand() * 900),
      speedLimitMph: position === null ? null : limit,
      turningForce: turning,
    });
  }
  events.sort((a, b) => a.at - b.at);
  return { samples: recorded(readings), events, utcOffsetMinutes: -300 };
}
