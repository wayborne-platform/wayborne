// What the spike's client scripts share: the local backend's URL, a client, and a trip upload
// built from real rows (encoded with the codec, scored with the app's scoreTrip).
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";
import { encodeTrip, quantisePositions } from "./codec.ts";
import type { TripRows } from "./rows.ts";
import { scoreRows } from "./score.ts";

const env = readFileSync(path.join(import.meta.dirname, "../.env.local"), "utf8");
export const convexUrl = /CONVEX_URL=(\S+)/.exec(env)![1]!;
export const siteUrl = /CONVEX_SITE_URL=(\S+)/.exec(env)![1]!;
export const api = anyApi;
export const client = () => new ConvexHttpClient(convexUrl);

/** The local backend's admin key, for internal functions. Read from the CLI's local state. */
export function adminClient() {
  const config = JSON.parse(
    readFileSync(path.join(import.meta.dirname, "../.convex/local/default/config.json"), "utf8"),
  ) as { adminKey: string };
  const c = new ConvexHttpClient(convexUrl);
  (c as unknown as { setAdminAuth: (key: string) => void }).setAdminAuth(config.adminKey);
  return c;
}

export const newTripId = () => randomBytes(16).toString("hex");
export const newUserId = (label: string) => `${label}-${randomBytes(4).toString("hex")}`;

/** The upload's arguments for a trip: summary as storage keeps it, the file, and its counts. */
export function uploadOf(rows: TripRows, endedAt = Date.now()) {
  const phone = quantisePositions(rows, 6);
  const file = encodeTrip(phone);
  const { stored } = scoreRows(phone);
  const duration = phone.samples.at(-1)!.at - phone.samples[0]!.at;
  const startedAt = endedAt - duration;
  return {
    summary: {
      startedAt,
      endedAt,
      lastSampleAt: endedAt,
      utcOffsetMinutes: phone.utcOffsetMinutes,
      adapter: "OBDII",
      distanceMiles: stored.distanceMiles,
      score:
        stored.score === null
          ? null
          : {
              formulaVersion: 3,
              factsVersion: 1,
              speedingThresholdMph: 5,
              score: stored.score,
              eventCount: stored.eventCount!,
              speedingEvents: stored.speedingEvents!,
              ...stored.subScores!,
              speedingSeconds: stored.speedingSeconds!,
              phonePickups: stored.phonePickups!,
              habits: Object.values(stored.habits!),
            },
      places: { start: "Maple Street", end: "Harbor Road" },
    },
    file: file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer,
    count: phone.samples.length,
    eventCount: phone.events.length,
    encoding: 1,
  };
}

/** Prints a check and remembers whether it held; `finish` exits non-zero if any failed. */
const failures: string[] = [];
export function check(label: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`);
  if (!ok) failures.push(label);
}
export function finish() {
  if (failures.length > 0) {
    console.log(`\n${failures.length} check(s) failed.`);
    process.exit(1);
  }
  console.log("\nAll checks passed.");
}

/** The error message a failed call gives, cut short. */
export async function errorOf(call: Promise<unknown>) {
  try {
    await call;
    return null;
  } catch (error) {
    return (error instanceof Error ? error.message : String(error)).slice(0, 300);
  }
}
