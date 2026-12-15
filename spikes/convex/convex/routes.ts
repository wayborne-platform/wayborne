// Q9. Reading one trip's route back, four ways. Each checks the caller (here: the `userId`
// argument or header, since auth is out of scope) and that the route has not expired.
import { v } from "convex/values";
import { action, internalQuery, mutation, query, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";

/** The trip's file id when `userId` owns it and its route is still kept, else null. */
async function routeFile(ctx: QueryCtx, userId: string, tripId: string, now: number) {
  const trip = await ctx.db
    .query("trips")
    .withIndex("by_user_trip", (q) => q.eq("userId", userId).eq("tripId", tripId))
    .unique();
  if (!trip || trip.deletedAt !== null || !trip.samples || trip.samples.expiresAt <= now) return null;
  return trip.samples.file;
}

export const routeFileOf = internalQuery({
  args: { userId: v.string(), tripId: v.string(), now: v.number() },
  handler: (ctx, { userId, tripId, now }) => routeFile(ctx, userId, tripId, now),
});

/** A query has a StorageReader: getUrl only. This shows what reading bytes in a query does. */
export const routeByQuery = query({
  args: { userId: v.string(), tripId: v.string() },
  handler: async (ctx, { userId, tripId }) => {
    const file = await routeFile(ctx, userId, tripId, Date.now());
    if (file === null) return null;
    const storage = ctx.storage as unknown as { get?: (id: typeof file) => Promise<Blob | null> };
    if (typeof storage.get !== "function") throw new Error("ctx.storage.get does not exist in a query.");
    const blob = await storage.get(file);
    return blob && (await blob.arrayBuffer());
  },
});

/** A mutation can read a file since convex 1.48 (counts toward its file read limits). */
export const routeByMutation = mutation({
  args: { userId: v.string(), tripId: v.string() },
  handler: async (ctx, { userId, tripId }) => {
    const file = await routeFile(ctx, userId, tripId, Date.now());
    if (file === null) return null;
    const blob = await ctx.storage.get(file);
    return blob && (await blob.arrayBuffer());
  },
});

/** An action: check in a query, then read the bytes. */
export const routeByAction = action({
  args: { userId: v.string(), tripId: v.string() },
  handler: async (ctx, { userId, tripId }): Promise<ArrayBuffer | null> => {
    const file = await ctx.runQuery(internal.routes.routeFileOf, { userId, tripId, now: Date.now() });
    if (file === null) return null;
    const blob = await ctx.storage.get(file);
    return blob && (await blob.arrayBuffer());
  },
});

/** The raw URL, to show that anyone holding it can download the file. Never give this to the app. */
export const rawUrl = query({
  args: { userId: v.string(), tripId: v.string() },
  handler: async (ctx, { userId, tripId }) => {
    const file = await routeFile(ctx, userId, tripId, Date.now());
    return file && (await ctx.storage.getUrl(file));
  },
});
