// Q10. Route expiry. Run: pnpm q10 (backend running)
// - A trip uploaded 100 days after it ended gets no file and no fresh 90 days.
// - The paged job deletes the files of routes past 90 days, sets samples to null, and a second
//   phone sees each expiry through the change cursor.
// The job takes `now` so the spike can run it "a day later" without waiting.
import { generatedTrip } from "./lib/drives.ts";
import { adminClient, api, check, client, finish, newTripId, newUserId, uploadOf } from "./lib/client.ts";
import { completions, logCursor } from "./lib/usage.ts";

const convex = client();
const admin = adminClient();
const userId = newUserId("q10");
const day = 86_400_000;
const now = Date.now();
const drive = generatedTrip(0.25, 10);

const filesBefore = (await convex.query(api.trips.counts, { userId })).files;
const lateId = newTripId();
const late = await convex.mutation(api.trips.upload, { userId, tripId: lateId, ...uploadOf(drive, now - 100 * day) });
const lateRow = await convex.query(api.trips.get, { userId, tripId: lateId });
const filesAfterLate = (await convex.query(api.trips.counts, { userId })).files;
check("a trip uploaded 100 days after it ended is stored without its route", lateRow?.samples === null && filesAfterLate === filesBefore, `samples ${JSON.stringify(lateRow?.samples)}, files ${filesBefore} -> ${filesAfterLate}`);
check("its route expiry is 90 days after it ended, already past", late.answer.routeExpiresAt === now - 10 * day);
check("its summary and score are kept", lateRow?.score !== null);

// Five trips that ended 89.5 days ago, one that ended today.
const old = Array.from({ length: 5 }, newTripId);
for (const id of old) await convex.mutation(api.trips.upload, { userId, tripId: id, ...uploadOf(drive, now - 89.5 * day) });
const freshId = newTripId();
await convex.mutation(api.trips.upload, { userId, tripId: freshId, ...uploadOf(drive, now) });
const before = await convex.query(api.trips.changes, { userId, after: null, limit: 100 });
const cursor = before.cursor;
const filesBeforeJob = (await convex.query(api.trips.counts, { userId })).files;

// The daily job, a day later, two trips a page.
const logs = await logCursor();
let pages = 0;
let expired = 0;
for (;;) {
  const page = await admin.mutation(api.trips.expireRoutes, { now: now + day, batch: 2 });
  pages += 1;
  expired += page.expired;
  if (!page.more) break;
}
const usage = await completions(logs, "trips:expireRoutes", pages);
console.log(`Expiry job: ${pages} pages, ${expired} routes expired; per page: ${usage.found.map((u) => `${u.databaseIoReadBytes} B read, ${u.databaseIoWriteBytes} B written`).join("; ")}`);
const filesAfterJob = (await convex.query(api.trips.counts, { userId })).files;
check("the job expired the five old routes (and any other user's due ones)", expired >= 5);
check("their files are deleted", filesBeforeJob - filesAfterJob >= 5, `${filesBeforeJob} -> ${filesAfterJob} files`);
const seen = await convex.query(api.trips.changes, { userId, after: cursor, limit: 100 });
const seenIds = seen.page.map((c: { tripId: string }) => c.tripId);
check("a second phone sees each expiry after its cursor", old.every((id) => seenIds.includes(id)) && seen.page.every((c: { hasRoute: boolean }) => !c.hasRoute), `${seen.page.length} changes`);
check("the fresh trip keeps its route and is not in the changes", !seenIds.includes(freshId) && (await convex.query(api.trips.get, { userId, tripId: freshId }))?.samples !== null);
check("expired trips keep their score", old.every((id) => seen.page.find((c: { tripId: string }) => c.tripId === id)?.score !== null));
const again = await admin.mutation(api.trips.expireRoutes, { now: now + day, batch: 2 });
check("running the job again finds nothing", again.expired === 0);
finish();
