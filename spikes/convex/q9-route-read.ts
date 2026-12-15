// Q9. Reading a route back. Run: pnpm q9 (backend running)
// Tries a query, a mutation, an action and an HTTP action that each check the caller and return
// one trip's file bytes, records what the backend logs as their usage, and shows that a raw file
// URL works for anyone who holds it.
import { generatedTrip } from "./lib/drives.ts";
import { decodeTrip } from "./lib/codec.ts";
import { api, check, client, errorOf, finish, newTripId, newUserId, siteUrl, uploadOf } from "./lib/client.ts";
import { completions, logCursor } from "./lib/usage.ts";

const convex = client();
const userId = newUserId("q9");
const stranger = newUserId("q9-stranger");
const tripId = newTripId();
const trip = uploadOf(generatedTrip(1, 9));
await convex.mutation(api.trips.upload, { userId, tripId, ...trip });
const size = trip.file.byteLength;
console.log(`Trip file: ${size} bytes`);
const same = (bytes: ArrayBuffer | null) =>
  bytes !== null && Buffer.from(bytes).equals(Buffer.from(trip.file)) && decodeTrip(new Uint8Array(bytes)).samples.length === trip.count;

let cursor = await logCursor();
const byQuery = await errorOf(convex.query(api.routes.routeByQuery, { userId, tripId }));
check("a query cannot read file bytes", byQuery !== null, byQuery ?? "");

const byMutation = await convex.mutation(api.routes.routeByMutation, { userId, tripId });
check("a mutation can return the bytes", same(byMutation));
const m = await completions(cursor, "routes:routeByMutation", 1);
console.log(`  mutation usage: ${JSON.stringify({ storageReadBytes: m.found[0]!.storageReadBytes, dbRead: m.found[0]!.databaseIoReadBytes, returnBytes: m.found[0]!.returnBytes })}`);

cursor = await logCursor();
const byAction = await convex.action(api.routes.routeByAction, { userId, tripId });
check("an action can return the bytes", same(byAction));
const a = await completions(cursor, "routes:routeByAction", 1);
console.log(`  action usage: ${JSON.stringify({ storageReadBytes: a.found[0]!.storageReadBytes, returnBytes: a.found[0]!.returnBytes })} (plus one internal query: routes:routeFileOf)`);
check("the action refuses another caller", (await convex.action(api.routes.routeByAction, { userId: stranger, tripId })) === null);

cursor = await logCursor();
const response = await fetch(`${siteUrl}/route?tripId=${tripId}`, { headers: { "x-user": userId } });
const httpBytes = await response.arrayBuffer();
check("an HTTP action can return the bytes", response.ok && same(httpBytes), `status ${response.status}, Cache-Control: ${response.headers.get("cache-control")}`);
const h = await completions(cursor, "GET /route", 1).catch(() => null);
console.log(`  HTTP action usage: ${h ? JSON.stringify({ storageReadBytes: h.found[0]!.storageReadBytes, networkEgressBytes: h.found[0]!.networkEgressBytes }) : "no completion under 'GET /route' in the log stream"}`);
const strangerResponse = await fetch(`${siteUrl}/route?tripId=${tripId}`, { headers: { "x-user": stranger } });
check("the HTTP action refuses another caller", strangerResponse.status === 404);

const url = await convex.query(api.routes.rawUrl, { userId, tripId });
console.log(`Raw URL: ${url}`);
const anonymous = await fetch(url!);
const anonymousBytes = await anonymous.arrayBuffer();
check("a raw file URL works with no caller at all", anonymous.ok && same(anonymousBytes), `status ${anonymous.status}, Cache-Control: ${anonymous.headers.get("cache-control")}`);
await convex.mutation(api.trips.remove, { userId, tripId });
const afterDelete = await fetch(url!);
check("the raw URL stops working once the file is deleted", afterDelete.status === 404, `status ${afterDelete.status}`);
finish();
