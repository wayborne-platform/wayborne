// Q6. Edits by version. Run: pnpm q6 (backend running)
// Phone A uploads (version 1). Phone B rescored after a formula change and edits version 1 ->
// version 2. A late place-name edit from phone A, still naming version 1, is refused and does not
// overwrite B's score. A then rebases onto version 2 and its edit lands.
import { generatedTrip } from "./lib/drives.ts";
import { api, check, client, finish, newTripId, newUserId, uploadOf } from "./lib/client.ts";

const convex = client();
const userId = newUserId("q6");
const tripId = newTripId();
const trip = uploadOf(generatedTrip(0.5, 6));
await convex.mutation(api.trips.upload, { userId, tripId, ...trip });
const v1 = await convex.query(api.trips.get, { userId, tripId });
check("upload is version 1", v1?.version === 1);

const rescored = { ...trip.summary.score!, formulaVersion: 4, score: trip.summary.score!.score - 3 };
const byB = await convex.mutation(api.trips.edit, { userId, tripId, baseVersion: 1, score: rescored });
check("phone B's edit of version 1 lands as version 2", byB.status === "edited" && byB.version === 2, JSON.stringify(byB));
const v2 = await convex.query(api.trips.get, { userId, tripId });

const lateA = await convex.mutation(api.trips.edit, { userId, tripId, baseVersion: 1, places: { start: "Late Name", end: "Harbor Road" }, score: trip.summary.score });
const afterLate = await convex.query(api.trips.get, { userId, tripId });
check("phone A's late edit naming version 1 is refused", lateA.status === "stale" && lateA.version === 2, JSON.stringify(lateA));
check("the refused edit overwrote nothing: B's score stays", afterLate?.score?.formulaVersion === 4 && afterLate?.score?.score === rescored.score);
check("the refused edit overwrote nothing: places unchanged", afterLate?.places?.start === "Maple Street");
check("the refused edit did not move the change cursor", afterLate?.changedAt === v2?.changedAt && afterLate?.version === 2);

const rebased = await convex.mutation(api.trips.edit, { userId, tripId, baseVersion: 2, places: { start: "Late Name", end: "Harbor Road" } });
const v3 = await convex.query(api.trips.get, { userId, tripId });
check("A's edit rebased on version 2 lands as version 3 and keeps B's score", rebased.status === "edited" && v3?.places?.start === "Late Name" && v3?.score?.formulaVersion === 4);
check("each edit moved the change timestamp forward", BigInt(v3!.changedAt) > BigInt(afterLate!.changedAt) && BigInt(afterLate!.changedAt) > BigInt(v1!.changedAt));

// A lost reply on an edit: resending it now names an old version and is refused, so the phone
// must re-read the trip to learn its edit already landed. See the results file.
const resent = await convex.mutation(api.trips.edit, { userId, tripId, baseVersion: 2, places: { start: "Late Name", end: "Harbor Road" } });
check("a resent edit (lost reply) answers stale, not edited", resent.status === "stale", JSON.stringify(resent));

await convex.mutation(api.trips.remove, { userId, tripId });
const onDeleted = await convex.mutation(api.trips.edit, { userId, tripId, baseVersion: 4, places: { start: "X", end: "Y" } });
check("an edit on a deleted trip is refused", onDeleted.status === "gone");
finish();
