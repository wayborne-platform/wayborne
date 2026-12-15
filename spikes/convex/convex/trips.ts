// The spike's trip functions. Auth is out of scope: every function takes `userId` as an argument
// where the real design would read `ctx.auth.getUserIdentity()`.
//
// Several functions take an optional `now`. The real design reads the server clock; the spike
// passes `now` so the 90 day rules can be shown without waiting 90 days.
import { v } from "convex/values";
import { getDocumentSize } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { scoreFields, summaryFields } from "./schema";

const day = 24 * 60 * 60 * 1000;
export const routeDays = 90;
/** The app's own cap on one trip file. The spike's probe raises it to find Convex's limit. */
const maxFileBytes = 1024 * 1024;
const maxSummaryBytes = 2048;

async function sha256(bytes: ArrayBuffer) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function tripOf(ctx: QueryCtx, userId: string, tripId: string) {
  return ctx.db
    .query("trips")
    .withIndex("by_user_trip", (q) => q.eq("userId", userId).eq("tripId", tripId))
    .unique();
}

const rollingMethod = v.union(v.literal("none"), v.literal("simple"), v.literal("cheap"));

/**
 * Uploads an ended trip: its summary and its trip file, in one transaction. Keyed on owner, trip
 * id and the file's SHA-256:
 * - first time: stores the file (unless its route is already past 90 days) and the summary;
 * - same file again: writes nothing and returns the first answer;
 * - a different file under the same id: refused ("conflict"), nothing written;
 * - the trip was deleted: stays deleted ("deleted"), nothing written.
 * `rolling` picks how the driver's rolling score is kept (Q8). `failAfterStore` throws after
 * every write, to show the file is rolled back with the summary (Q1).
 */
export const upload = mutation({
  args: {
    userId: v.string(),
    tripId: v.string(),
    summary: v.object(summaryFields),
    file: v.bytes(),
    count: v.number(),
    eventCount: v.number(),
    encoding: v.number(),
    rolling: v.optional(rollingMethod),
    failAfterStore: v.optional(v.boolean()),
    now: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const now = args.now ?? Date.now();
    if (!/^[0-9a-f]{32}$/.test(args.tripId)) throw new Error("Not a trip id.");
    if (args.file.byteLength > maxFileBytes) throw new Error(`Trip file over ${maxFileBytes} bytes.`);
    if (args.encoding !== 1) throw new Error("Unknown encoding.");
    if (getDocumentSize(args.summary) > maxSummaryBytes) throw new Error("Summary too large.");
    if (args.summary.endedAt > now + 5 * 60_000) throw new Error("Trip ends in the future.");
    const answer = await uploadOnce(ctx, args, now);
    // The transaction's own counters, for Q8. Not part of the answer.
    const m = await ctx.meta.getTransactionMetrics();
    return {
      answer,
      metrics: {
        bytesRead: m.bytesRead.used,
        bytesWritten: m.bytesWritten.used,
        documentsRead: m.documentsRead.used,
        documentsWritten: m.documentsWritten.used,
        fileWriteBytes: m.fileWriteBytes.used,
        filesWritten: m.filesWritten.used,
      },
    };
  },
});

type UploadArgs = {
  userId: string;
  tripId: string;
  summary: Pick<Doc<"trips">, keyof typeof summaryFields>;
  file: ArrayBuffer;
  count: number;
  eventCount: number;
  encoding: number;
  rolling?: "none" | "simple" | "cheap";
  failAfterStore?: boolean;
};

async function uploadOnce(ctx: MutationCtx, args: UploadArgs, now: number) {
    const uploadHash = await sha256(args.file);
    const existing = await tripOf(ctx, args.userId, args.tripId);
    const routeExpiresAt = args.summary.endedAt + routeDays * day;
    if (existing) {
      if (existing.deletedAt !== null) return { status: "deleted" as const, tripId: args.tripId };
      if (existing.uploadHash !== uploadHash) return { status: "conflict" as const, tripId: args.tripId };
      return { status: "stored" as const, tripId: args.tripId, uploadHash, routeExpiresAt };
    }
    // The route's 90 days run from the trip's end, never from the upload.
    const file = routeExpiresAt > now ? await ctx.storage.store(new Blob([args.file])) : null;
    await ctx.db.insert("trips", {
      userId: args.userId,
      tripId: args.tripId,
      changedAt: ctx.db.vars.commitTs,
      version: 1,
      uploadHash,
      ...args.summary,
      samples:
        file === null
          ? null
          : { file, bytes: args.file.byteLength, count: args.count, eventCount: args.eventCount, encoding: args.encoding, expiresAt: routeExpiresAt },
      deletedAt: null,
    });
    if (args.failAfterStore) throw new Error(`Failing on purpose after storing file ${file}.`);
    if (args.rolling === "simple") await rollingSimple(ctx, args.userId, now);
    if (args.rolling === "cheap") await rollingCheap(ctx, args.userId, args.summary, now);
    return { status: "stored" as const, tripId: args.tripId, uploadHash, routeExpiresAt };
}

/** Rolling score, simple method: read the last 30 days of summaries on each upload. */
async function rollingSimple(ctx: MutationCtx, userId: string, now: number) {
  const trips = await ctx.db
    .query("trips")
    .withIndex("by_user_started", (q) => q.eq("userId", userId).gte("startedAt", now - 30 * day))
    .collect();
  const scored = trips.filter((t) => t.deletedAt === null && t.score !== null);
  const rollingScore = scored.length === 0 ? null : Math.round(scored.reduce((s, t) => s + t.score!.score, 0) / scored.length);
  await saveUser(ctx, userId, { rollingScore });
}

/** Rolling score, cheap method: one small per-driver document holds the window's facts. */
async function rollingCheap(ctx: MutationCtx, userId: string, summary: Pick<Doc<"trips">, "startedAt" | "score">, now: number) {
  const user = await ctx.db.query("users").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
  const window = (user?.window ?? []).filter(([startedAt]) => startedAt! >= now - 30 * day);
  const s = summary.score;
  if (s !== null)
    window.push([summary.startedAt, s.score, s.speedControl, s.acceleration, s.braking, s.highSpeed, s.timeOfDay, s.distraction, s.speedingSeconds, s.phonePickups]);
  const rollingScore = window.length === 0 ? null : Math.round(window.reduce((sum, row) => sum + row[1]!, 0) / window.length);
  await saveUser(ctx, userId, { rollingScore, window }, user);
}

/** Writes the driver's derived fields. `known` is the driver row when the caller already read it. */
async function saveUser(ctx: MutationCtx, userId: string, fields: { rollingScore: number | null; window?: number[][] }, known?: Doc<"users"> | null) {
  const user = known !== undefined ? known : await ctx.db.query("users").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
  if (user) await ctx.db.patch(user._id, fields);
  else await ctx.db.insert("users", { userId, ...fields });
}

/**
 * Edits a summary: a new score or late place names. Names the version it changes; an edit
 * against any other version is refused and writes nothing.
 */
export const edit = mutation({
  args: {
    userId: v.string(),
    tripId: v.string(),
    baseVersion: v.number(),
    score: v.optional(scoreFields),
    places: v.optional(summaryFields.places),
  },
  handler: async (ctx, args) => {
    const trip = await tripOf(ctx, args.userId, args.tripId);
    if (!trip || trip.deletedAt !== null) return { status: "gone" as const };
    if (trip.version !== args.baseVersion) return { status: "stale" as const, version: trip.version };
    const version = trip.version + 1;
    await ctx.db.patch(trip._id, {
      ...(args.score !== undefined ? { score: args.score } : {}),
      ...(args.places !== undefined ? { places: args.places } : {}),
      version,
      changedAt: ctx.db.vars.commitTs,
    });
    return { status: "edited" as const, version };
  },
});

/**
 * Deletes a trip: removes its file and leaves a marker. A trip the server never had gets a
 * marker too, so an upload that arrives later stays deleted.
 */
export const remove = mutation({
  args: { userId: v.string(), tripId: v.string(), now: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const now = args.now ?? Date.now();
    const trip = await tripOf(ctx, args.userId, args.tripId);
    if (trip?.deletedAt != null) return { status: "deleted" as const };
    if (trip?.samples) await ctx.storage.delete(trip.samples.file);
    const marker = { samples: null, score: null, places: null, distanceMiles: null, deletedAt: now, changedAt: ctx.db.vars.commitTs };
    if (trip) await ctx.db.patch(trip._id, { ...marker, version: trip.version + 1 });
    else
      await ctx.db.insert("trips", {
        userId: args.userId, tripId: args.tripId, version: 1, uploadHash: "",
        startedAt: 0, endedAt: 0, lastSampleAt: 0, utcOffsetMinutes: null, adapter: "", ...marker,
      });
    return { status: "deleted" as const };
  },
});

const cursor = v.union(v.null(), v.object({ changedAt: v.int64(), creationTime: v.number() }));

/** One change as the phone applies it. No file id leaves the server. */
function changeOf(trip: Doc<"trips">) {
  const { _id, _creationTime, userId: _u, samples, uploadHash: _h, ...summary } = trip;
  return {
    ...summary,
    hasRoute: samples !== null,
    routeExpiresAt: samples?.expiresAt ?? null,
  };
}

/**
 * Changes after `after`, oldest first: new trips, edits, expired routes and deletion markers, in
 * commit order. Rows that share a commit timestamp (all rows one mutation writes) sit in the
 * index by _creationTime, the index's implicit last field, so the cursor carries both and the
 * read is two index ranges: the rest of the cursor's tie, then everything later. No row before
 * the cursor is read again. Reads `limit + 1` rows so the last page says it is the last.
 */
export const changes = query({
  args: { userId: v.string(), after: cursor, limit: v.number() },
  handler: async (ctx, { userId, after, limit }) => {
    const index = ctx.db.query("trips");
    const rest =
      after === null
        ? []
        : await index
            .withIndex("by_user_changed", (q) =>
              q.eq("userId", userId).eq("changedAt", after.changedAt).gt("_creationTime", after.creationTime),
            )
            .take(limit + 1);
    const later =
      rest.length > limit
        ? []
        : await ctx.db
            .query("trips")
            .withIndex("by_user_changed", (q) =>
              after === null ? q.eq("userId", userId) : q.eq("userId", userId).gt("changedAt", after.changedAt),
            )
            .take(limit + 1 - rest.length);
    const rows = [...rest, ...later];
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const metrics = await ctx.meta.getTransactionMetrics();
    return {
      page: page.map(changeOf),
      cursor: last ? { changedAt: last.changedAt as bigint, creationTime: last._creationTime } : after,
      isDone: rows.length <= limit,
      metrics: { bytesRead: metrics.bytesRead.used, documentsRead: metrics.documentsRead.used },
    };
  },
});

/** The small "anything new?" check on app open: is there any change after the cursor? */
export const anythingNew = query({
  args: { userId: v.string(), after: cursor },
  handler: async (ctx, { userId, after }) => {
    const row = await ctx.db
      .query("trips")
      .withIndex("by_user_changed", (q) =>
        after === null ? q.eq("userId", userId) : q.eq("userId", userId).gt("changedAt", after.changedAt),
      )
      .first();
    const metrics = await ctx.meta.getTransactionMetrics();
    return { anything: row !== null, metrics: { bytesRead: metrics.bytesRead.used, documentsRead: metrics.documentsRead.used } };
  },
});

/** One trip's summary row as stored, for the spike's checks. */
export const get = query({
  args: { userId: v.string(), tripId: v.string() },
  handler: async (ctx, { userId, tripId }) => {
    const trip = await tripOf(ctx, userId, tripId);
    return trip && { ...trip, changedAt: String(trip.changedAt) };
  },
});

/** How many trip rows and stored files exist for a user, for the spike's checks. */
export const counts = query({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const trips = await ctx.db.query("trips").withIndex("by_user_trip", (q) => q.eq("userId", userId)).collect();
    const files = await ctx.db.system.query("_storage").collect();
    return { trips: trips.length, files: files.length };
  },
});

/**
 * Route expiry, one page: deletes the files of trips whose route expired before `now`, sets
 * their samples to null (a change the cursor carries), and says whether more remain. A cron
 * would run it daily and schedule itself again while `more` is true.
 */
export const expireRoutes = internalMutation({
  args: { now: v.optional(v.number()), batch: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const now = args.now ?? Date.now();
    const batch = args.batch ?? 100;
    const due = await ctx.db
      .query("trips")
      .withIndex("by_expiry", (q) => q.gte("samples.expiresAt", 0).lt("samples.expiresAt", now))
      .take(batch + 1);
    for (const trip of due.slice(0, batch)) {
      if (trip.samples) await ctx.storage.delete(trip.samples.file);
      await ctx.db.patch(trip._id, { samples: null, changedAt: ctx.db.vars.commitTs });
    }
    return { expired: Math.min(due.length, batch), more: due.length > batch };
  },
});

/** Inserts `count` summary-only trips for a user, spread over `days`, for restore measurements. */
export const seed = internalMutation({
  args: { userId: v.string(), count: v.number(), days: v.number(), now: v.number(), summary: v.object(summaryFields) },
  handler: async (ctx, { userId, count, days, now, summary }) => {
    for (let i = 0; i < count; i += 1) {
      const startedAt = now - (days * day * (count - i)) / count;
      await ctx.db.insert("trips", {
        userId, tripId: i.toString(16).padStart(32, "0"), changedAt: ctx.db.vars.commitTs, version: 1,
        uploadHash: "0".repeat(64), ...summary, startedAt, endedAt: startedAt + 30 * 60_000, lastSampleAt: startedAt + 30 * 60_000,
        samples: null, deletedAt: null,
      });
    }
  },
});
