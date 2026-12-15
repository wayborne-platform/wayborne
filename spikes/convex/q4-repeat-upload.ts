// Q4. Upload is safe to repeat. Run: pnpm q4 (backend running)
// - The same upload twice writes once and answers the same.
// - A different file under the same trip id is refused.
// - A deleted trip stays deleted when an old upload arrives (deleted after upload, and deleted
//   before the server ever had it).
import { generatedTrip } from "./lib/drives.ts";
import { api, check, client, finish, newTripId, newUserId, uploadOf } from "./lib/client.ts";

const convex = client();
const userId = newUserId("q4");
const trip = uploadOf(generatedTrip(0.5, 4));
const tripId = newTripId();

const first = await convex.mutation(api.trips.upload, { userId, tripId, ...trip });
const rowAfterFirst = await convex.query(api.trips.get, { userId, tripId });
const filesAfterFirst = (await convex.query(api.trips.counts, { userId })).files;
const second = await convex.mutation(api.trips.upload, { userId, tripId, ...trip });
const rowAfterSecond = await convex.query(api.trips.get, { userId, tripId });
const filesAfterSecond = (await convex.query(api.trips.counts, { userId })).files;
console.log("first answer: ", JSON.stringify(first.answer));
console.log("second answer:", JSON.stringify(second.answer));
check("same upload twice: same answer", JSON.stringify(first.answer) === JSON.stringify(second.answer));
check("same upload twice: no new file", filesAfterFirst === filesAfterSecond, `${filesAfterFirst} -> ${filesAfterSecond}`);
check("same upload twice: row untouched (same commit timestamp)", rowAfterFirst?.changedAt === rowAfterSecond?.changedAt, `${rowAfterFirst?.changedAt}`);
check("same upload twice: second call wrote no documents", second.metrics.documentsWritten === 0 && second.metrics.filesWritten === 0, JSON.stringify(second.metrics));

const other = uploadOf(generatedTrip(0.5, 5));
const conflict = await convex.mutation(api.trips.upload, { userId, tripId, ...other });
const rowAfterConflict = await convex.query(api.trips.get, { userId, tripId });
check("different file, same id: refused", conflict.answer.status === "conflict", JSON.stringify(conflict.answer));
check("different file, same id: nothing written", conflict.metrics.documentsWritten === 0 && rowAfterConflict?.uploadHash === rowAfterFirst?.uploadHash);

await convex.mutation(api.trips.remove, { userId, tripId });
const late = await convex.mutation(api.trips.upload, { userId, tripId, ...trip });
const rowAfterLate = await convex.query(api.trips.get, { userId, tripId });
check("deleted, then the old upload again: stays deleted", late.answer.status === "deleted" && rowAfterLate?.deletedAt !== null && rowAfterLate?.samples === null, JSON.stringify(late.answer));
check("deleted, then the old upload again: no file", late.metrics.filesWritten === 0);

const neverSeen = newTripId();
await convex.mutation(api.trips.remove, { userId, tripId: neverSeen });
const afterMarker = await convex.mutation(api.trips.upload, { userId, tripId: neverSeen, ...trip });
check("deleted before the server had it, then uploaded: stays deleted", afterMarker.answer.status === "deleted", JSON.stringify(afterMarker.answer));

const otherUser = newUserId("q4-other");
const sameIdOtherUser = await convex.mutation(api.trips.upload, { userId: otherUser, tripId, ...trip });
check("same trip id under another account is a separate trip", sameIdOtherUser.answer.status === "stored");
finish();
