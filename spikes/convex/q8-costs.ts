// Q8. What it costs. Run: pnpm q8 (backend running)
//
// A standard driver: 60 trips of 30 minutes a month. Three drivers upload a month of trips each,
// one per rolling-score method, and the backend's own per-call usage numbers are read from its
// log stream (lib/usage.ts). Per-upload numbers are the mean of the last 30 uploads, when the
// 30 day window is full. Then a 200-trip restore and an empty "anything new?" check.
import { getConvexSize } from "convex/values";
import { generatedTrip } from "./lib/drives.ts";
import { adminClient, api, client, newTripId, newUserId, uploadOf } from "./lib/client.ts";
import { completions, logCursor, mean, sum } from "./lib/usage.ts";

const convex = client();
const admin = adminClient();
const day = 86_400_000;
const now = Date.now();
const drive = generatedTrip(0.5, 8);
const kb = (n: number) => `${(n / 1024).toFixed(2)} KB`;
const row = (label: string, u: { r: number; w: number; idx?: number; file?: number }) =>
  console.log(`  ${label.padEnd(44)} read ${kb(u.r).padStart(10)}  write ${kb(u.w).padStart(9)}${u.idx !== undefined ? `  index rows ${u.idx}` : ""}${u.file !== undefined ? `  file ${kb(u.file)}` : ""}`);

const results: Record<string, number> = {};
console.log("Per upload (mean of uploads 31 to 60 of a month):");
for (const method of ["none", "simple", "cheap"] as const) {
  const userId = newUserId(`q8-${method}`);
  const cursor = await logCursor();
  for (let i = 0; i < 60; i += 1) {
    const endedAt = now - 30 * day + (i + 0.5) * (30 * day / 60);
    await convex.mutation(api.trips.upload, { userId, tripId: newTripId(), ...uploadOf(drive, endedAt), rolling: method });
  }
  const { found } = await completions(cursor, "trips:upload", 60);
  const last = found.slice(30);
  const r = mean(last, "databaseIoReadBytes");
  const w = mean(last, "databaseIoWriteBytes");
  results[`upload-${method}`] = r + w;
  row(method === "none" ? "trips only" : method === "simple" ? "rolling: read 30 days of summaries" : "rolling: one per-driver document", {
    r, w, idx: mean(last, "databaseWriteIndexRows"), file: mean(last, "storageWriteBytes"),
  });
  const final = found.at(-1)!;
  row("  the 60th upload alone (59 trips in window)", { r: final.databaseIoReadBytes, w: final.databaseIoWriteBytes });
  results[`upload-${method}-60th`] = final.databaseIoReadBytes + final.databaseIoWriteBytes;
}

// One summary row, computed for comparison with the measured numbers.
const sample = uploadOf(drive, now);
const rowShape = {
  _id: "k".repeat(32), _creationTime: now, userId: "q8-none-00000000", tripId: newTripId(), changedAt: 1797375113527014646n, version: 1,
  uploadHash: "0".repeat(64), ...sample.summary,
  samples: { file: "k".repeat(32), bytes: sample.file.byteLength, count: sample.count, eventCount: sample.eventCount, encoding: 1, expiresAt: now },
  deletedAt: null,
};
console.log(`  computed (getConvexSize) size of one summary document: ${getConvexSize(rowShape)} bytes; trip file ${sample.file.byteLength} bytes`);

// Restore: 200 trips seeded as summaries, read in pages of 100, by a fresh phone.
const restoreUser = newUserId("q8-restore");
await admin.mutation(api.trips.seed, { userId: restoreUser, count: 200, days: 100, now, summary: sample.summary });
let cursor = await logCursor();
let after = null;
let pages = 0;
for (;;) {
  const page = await convex.query(api.trips.changes, { userId: restoreUser, after, limit: 100 });
  after = page.cursor;
  pages += 1;
  if (page.isDone) break;
}
const restore = await completions(cursor, "trips:changes", pages);
const restoreRead = sum(restore.found, "databaseIoReadBytes");
console.log(`\nRestore of 200 trips: ${pages} calls, read ${kb(restoreRead)} (${restore.found.map((u) => u.databaseReadDocuments).join("+")} documents), returned ${kb(restore.found.reduce((s, u) => s + u.returnBytes, 0))}`);
results.restore = restoreRead;

cursor = await logCursor();
await convex.query(api.trips.anythingNew, { userId: restoreUser, after });
const empty = await completions(cursor, "trips:anythingNew", 1);
console.log(`Empty "anything new?" check: read ${empty.found[0]!.databaseIoReadBytes} bytes, ${empty.found[0]!.databaseReadDocuments} documents`);
results.empty = empty.found[0]!.databaseIoReadBytes;

// A month for one standard driver: 60 uploads and 4 app opens a day (one empty check each).
const month = (upload: number) => 60 * upload + 4 * 30 * results.empty!;
const gib = 2 ** 30;
console.log("\nA month for one standard driver (60 uploads, 120 empty checks), and drivers under 1 GiB of database I/O:");
console.log("  (steady state: each upload costs what the 60th did, since a standard driver always has about 60 trips in the window)");
for (const method of ["none", "simple", "cheap"]) {
  const bytes = month(results[`upload-${method}-60th`]!);
  console.log(`  ${method.padEnd(7)} ${kb(bytes).padStart(10)} a month -> ${Math.floor(gib / bytes)} drivers`);
}
console.log(`  function calls a month: 60 uploads + 120 checks = 180 -> ${Math.floor(1_000_000 / 180)} drivers under 1M calls (live query reruns and social screens not counted)`);

