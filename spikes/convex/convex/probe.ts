// Q1 and Q7 probes that are not part of the design.
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

/**
 * Takes `bytes` as an argument, stores them as a file, and returns the file id and size. No app
 * cap, so a run can find Convex's own limit on one bytes argument.
 */
export const storeBytes = mutation({
  args: { bytes: v.bytes() },
  handler: async (ctx, { bytes }) => {
    const file = await ctx.storage.store(new Blob([bytes]));
    return { file, size: bytes.byteLength };
  },
});

/** Same, but returns the bytes' length without storing: separates the argument limit from storage. */
export const echoLength = mutation({
  args: { bytes: v.bytes() },
  handler: async (_ctx, { bytes }) => bytes.byteLength,
});

/**
 * Inserts one marker row with `_creationTime` taken now and then burns `spinMs` of CPU before
 * committing. Two of these, the first spinning longer, commit in the opposite order to their
 * creation times (Q7).
 */
export const slowInsert = mutation({
  args: { userId: v.string(), tripId: v.string(), spinMs: v.number() },
  handler: async (ctx, { userId, tripId, spinMs }) => {
    const id = await ctx.db.insert("trips", {
      userId, tripId, changedAt: ctx.db.vars.commitTs, version: 1, uploadHash: "",
      startedAt: 0, endedAt: 0, lastSampleAt: 0, utcOffsetMinutes: null, adapter: "probe",
      distanceMiles: null, score: null, places: null, samples: null, deletedAt: null,
    });
    // Convex fixes Date.now() within a function, so spin with a counted loop. `spinMs` is rough.
    let sink = 0;
    for (let i = 0; i < spinMs * 100_000; i += 1) sink += i % 7;
    if (sink < 0) throw new Error("unreachable");
    const doc = await ctx.db.get(id);
    return { creationTime: doc!._creationTime };
  },
});

/** A user's rows by `_creationTime` and by commit time, for Q7. */
export const orders = query({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const rows = await ctx.db.query("trips").withIndex("by_user_changed", (q) => q.eq("userId", userId)).collect();
    return rows.map((r) => ({ tripId: r.tripId, creationTime: r._creationTime, changedAt: String(r.changedAt) }));
  },
});
