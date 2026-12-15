// Q1. One call, one transaction. Run: pnpm q1 (with the backend running: pnpm backend)
// - A mutation takes the trip file as v.bytes(), stores it with ctx.storage.store, and inserts
//   the summary with the file id, in one transaction.
// - If it throws after storing, the file is gone too.
// - The largest bytes argument that works, and the error just over it.
import { generatedTrip } from "./lib/drives.ts";
import { ConvexClient } from "convex/browser";
import { adminClient, api, check, client, convexUrl, errorOf, finish, newTripId, newUserId, uploadOf } from "./lib/client.ts";

const convex = client();
const admin = adminClient();
const userId = newUserId("q1");
const trip = uploadOf(generatedTrip(0.5, 1));
console.log(`Trip file: ${trip.file.byteLength} bytes, ${trip.count} samples`);

const filesBefore = (await convex.query(api.trips.counts, { userId })).files;
const tripId = newTripId();
const { answer } = await convex.mutation(api.trips.upload, { userId, tripId, ...trip });
const stored = await convex.query(api.trips.get, { userId, tripId });
const after = await convex.query(api.trips.counts, { userId });
check("upload stores the summary with a file id", answer.status === "stored" && stored?.samples?.file !== undefined, `file ${stored?.samples?.file}`);
check("upload stores exactly one file", after.files === filesBefore + 1, `${filesBefore} -> ${after.files} files`);

const failId = newTripId();
const failure = await errorOf(convex.mutation(api.trips.upload, { userId, tripId: failId, ...trip, failAfterStore: true }));
const afterFail = await convex.query(api.trips.counts, { userId });
const failRow = await convex.query(api.trips.get, { userId, tripId: failId });
check("a throw after storing reaches the client", failure !== null, failure ?? "");
check("the file stored before the throw is gone", afterFail.files === after.files, `${after.files} -> ${afterFail.files} files`);
check("the summary inserted before the throw is gone", failRow === null);

// The real boundary on one bytes argument. Binary search on whole KiB with the probe mutation,
// which stores the file with no app cap.
async function works(size: number) {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 4096) bytes[i] = i & 0xff;
  return errorOf(admin.mutation(api.probe.storeBytes, { bytes: bytes.buffer }));
}
let low = 512 * 1024; // known to work
let high = 32 * 1024 * 1024; // assumed to fail
check("512 KiB works", (await works(low)) === null);
const highError = await works(high);
check("32 MiB fails", highError !== null, highError ?? "");
while (high - low > 1024) {
  const mid = Math.floor((low + high) / 2 / 1024) * 1024;
  if ((await works(mid)) === null) low = mid;
  else high = mid;
}
// Then to the byte.
while (high - low > 1) {
  const mid = Math.floor((low + high) / 2);
  if ((await works(mid)) === null) low = mid;
  else high = mid;
}
const overError = await works(high);
console.log(`\nLargest bytes argument stored: ${low} bytes (${(low / 1048576).toFixed(4)} MiB)`);
console.log(`Smallest that fails: ${high} bytes. Error: ${overError}`);
// Is the limit on the argument or on the file? Same size without storing.
const echoOver = await errorOf(admin.mutation(api.probe.echoLength, { bytes: new Uint8Array(high).buffer }));
console.log(`Same size, not stored (echoLength): ${echoOver ?? "works"}`);

// The app would call over the WebSocket client, not HTTP. Coarse search in 256 KiB steps there.
// A fresh client per try, with a 20 s timeout: an oversized message does not come back as an error.
async function wsWorks(size: number) {
  const ws = new ConvexClient(convexUrl);
  const timeout = new Promise<string>((resolve) => setTimeout(() => resolve("no reply within 20 s (the call hangs)"), 20_000));
  const result = await Promise.race([errorOf(ws.mutation(api.probe.echoLength, { bytes: new Uint8Array(size).buffer })), timeout]);
  await ws.close();
  return result;
}
let wsLow = 512 * 1024;
let wsHigh = 32 * 1024 * 1024;
while (wsHigh - wsLow > 256 * 1024) {
  const mid = Math.floor((wsLow + wsHigh) / 2 / 1024) * 1024;
  if ((await wsWorks(mid)) === null) wsLow = mid;
  else wsHigh = mid;
}
console.log(`WebSocket client: ${(wsLow / 1048576).toFixed(2)} MiB works, ${(wsHigh / 1048576).toFixed(2)} MiB fails: ${await wsWorks(wsHigh)}`);
finish();
process.exit(0);
