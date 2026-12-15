// Q7. The change cursor. Run: pnpm q7 (backend running)
// 1. Confirms ctx.db.vars.commitTs exists in the installed convex and when it arrived.
// 2. A second phone pages through changes, two at a time, then one at a time, across: new trips,
//    an edit, two route expiries written by one job (so they share a commit timestamp: the
//    tie-breaker case), and a deletion marker. Its copy must end equal to the server.
// 3. Two mutations made to commit in the opposite order to their _creationTime: a creation-time
//    cursor misses a row, the commit-time cursor does not.
import { readFileSync } from "node:fs";
import path from "node:path";
import { generatedTrip } from "./lib/drives.ts";
import { adminClient, api, check, client, finish, newTripId, newUserId, uploadOf } from "./lib/client.ts";

const pkg = path.join(import.meta.dirname, "node_modules/convex");
const version = (JSON.parse(readFileSync(path.join(pkg, "package.json"), "utf8")) as { version: string }).version;
const types = readFileSync(path.join(pkg, "dist/esm-types/server/database.d.ts"), "utf8");
const changelog = readFileSync(path.join(pkg, "CHANGELOG.md"), "utf8");
const introducedIn = /## (\d+\.\d+\.\d+)\n(?:(?!## )[\s\S])*?ctx\.db\.vars\.commitTs/.exec(changelog)?.[1];
check("ctx.db.vars.commitTs is in the installed types", types.includes("commitTs: CommitTsPlaceholder"), `convex ${version}, database.d.ts`);
console.log(`  CHANGELOG.md: first mentioned under ${introducedIn}`);

const convex = client();
const admin = adminClient();
const userId = newUserId("q7");
const day = 86_400_000;
type Change = { tripId: string; version: number; deletedAt: number | null; hasRoute: boolean };
type Cursor = { changedAt: bigint; creationTime: number; id: string } | null;

/** The second phone: its copy of the trips, and its cursor, written together after each page. */
const copy = new Map<string, Change>();
let cursor: Cursor = null;
async function pull(limit: number) {
  let pages = 0;
  for (;;) {
    const page = await convex.query(api.trips.changes, { userId, after: cursor, limit });
    for (const change of page.page as Change[]) copy.set(change.tripId, change);
    cursor = page.cursor;
    pages += 1;
    if (page.isDone) return pages;
  }
}
async function serverState() {
  const all = await convex.query(api.trips.changes, { userId, after: null, limit: 1000 });
  return new Map((all.page as Change[]).map((c) => [c.tripId, c]));
}
const same = (a: Map<string, Change>, b: Map<string, Change>) =>
  a.size === b.size && [...a].every(([k, v]) => {
    const w = b.get(k);
    return w && w.version === v.version && w.deletedAt === v.deletedAt && w.hasRoute === v.hasRoute;
  });

const ids = Array.from({ length: 5 }, newTripId);
const now = Date.now();
// Trips 0 and 1 ended 89.5 days ago, so the expiry job run "a day later" takes both routes.
for (const [i, id] of ids.entries())
  await convex.mutation(api.trips.upload, { userId, tripId: id, ...uploadOf(generatedTrip(0.1, 70 + i), i < 2 ? now - 89.5 * day : now) });
console.log(`pull 1: ${await pull(2)} pages`);
check("after new trips, the copy matches the server", same(copy, await serverState()), `${copy.size} trips`);

await convex.mutation(api.trips.edit, { userId, tripId: ids[2]!, baseVersion: 1, places: { start: "Renamed", end: null } });
const expiry = await admin.mutation(api.trips.expireRoutes, { now: now + day, batch: 100 });
await convex.mutation(api.trips.remove, { userId, tripId: ids[3]! });
const rows = await convex.query(api.probe.orders, { userId });
const expiredTs = rows.filter((r: { tripId: string }) => r.tripId === ids[0] || r.tripId === ids[1]).map((r: { changedAt: string }) => r.changedAt);
console.log(`expiry job expired ${expiry.expired} route(s); the two expired rows' commit timestamps: ${expiredTs.join(", ")}`);
check("the two expired rows share one commit timestamp", expiredTs.length === 2 && expiredTs[0] === expiredTs[1]);
console.log(`pull 2 (one change per page, so the tie splits across pages): ${await pull(1)} pages`);
check("after an edit, two expiries and a deletion, the copy matches the server", same(copy, await serverState()));
check("the copy saw the edit", copy.get(ids[2]!)?.version === 2);
check("the copy saw both expiries", copy.get(ids[0]!)?.hasRoute === false && copy.get(ids[1]!)?.hasRoute === false);
check("the copy saw the deletion marker", copy.get(ids[3]!)?.deletedAt !== null);
const empty = await convex.query(api.trips.changes, { userId, after: cursor, limit: 10 });
check("nothing new after the cursor", empty.page.length === 0, `read ${empty.metrics.documentsRead} documents`);

// Without the tie-breaker: a cursor of the commit timestamp alone, with `gt`, loses the second
// row of a shared timestamp when a page ends between them.
const tieUser = userId;
const firstExpired = rows.find((r: { tripId: string }) => r.tripId === ids[0] || r.tripId === ids[1])!;
const sharedTs = BigInt(firstExpired.changedAt);
const afterTie = (await convex.query(api.probe.orders, { userId: tieUser })).filter((r: { changedAt: string }) => BigInt(r.changedAt) > sharedTs);
check("a timestamp-only cursor (gt) skips the other row of the tie", !afterTie.some((r: { tripId: string; changedAt: string }) => r.changedAt === firstExpired.changedAt), "so the cursor carries _creationTime and _id too");

// Out of order: A starts first and spins; B starts 50 ms later and commits first. B goes through
// its own client: ConvexHttpClient runs one client's mutations one at a time.
const raceUser = newUserId("q7-race");
const a = convex.mutation(api.probe.slowInsert, { userId: raceUser, tripId: "a", spinMs: 6000 });
await new Promise((r) => setTimeout(r, 50));
await client().mutation(api.probe.slowInsert, { userId: raceUser, tripId: "b", spinMs: 0 });
// A phone syncs now, between B's commit and A's.
const seen = await convex.query(api.probe.orders, { userId: raceUser });
const aDone = await a;
const all = await convex.query(api.probe.orders, { userId: raceUser });
const rowA = all.find((r: { tripId: string }) => r.tripId === "a")!;
const rowB = all.find((r: { tripId: string }) => r.tripId === "b")!;
console.log(`A: _creationTime ${rowA.creationTime}, commit ${rowA.changedAt}; B: _creationTime ${rowB.creationTime}, commit ${rowB.changedAt}; rows seen mid-race: ${seen.map((r: { tripId: string }) => r.tripId).join(",")}; A returned ${JSON.stringify(aDone)}`);
const reversed = rowA.creationTime < rowB.creationTime && BigInt(rowA.changedAt) > BigInt(rowB.changedAt);
check("A and B committed in the opposite order to their _creationTime", reversed);
if (reversed && seen.length === 1) {
  const creationCursor = Math.max(...seen.map((r: { creationTime: number }) => r.creationTime));
  const commitCursor = seen.map((r: { changedAt: string }) => BigInt(r.changedAt)).reduce((x: bigint, y: bigint) => (x > y ? x : y));
  const byCreation = all.filter((r: { creationTime: number }) => r.creationTime > creationCursor).map((r: { tripId: string }) => r.tripId);
  const byCommit = all.filter((r: { changedAt: string }) => BigInt(r.changedAt) > commitCursor).map((r: { tripId: string }) => r.tripId);
  check("a _creationTime cursor misses A", !byCreation.includes("a"), `next page by creation time: [${byCreation}]`);
  check("the commit-time cursor finds A", byCommit.includes("a"), `next page by commit time: [${byCommit}]`);
} else check("the phone synced between the two commits", false, "timing did not line up; rerun");
finish();
