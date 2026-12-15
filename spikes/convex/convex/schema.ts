import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/** What storage keeps of a scored trip (src/features/drive/storage.ts trip_score), or null. */
export const scoreFields = v.union(
  v.null(),
  v.object({
    formulaVersion: v.number(),
    factsVersion: v.number(),
    speedingThresholdMph: v.number(),
    score: v.number(),
    eventCount: v.number(),
    speedingEvents: v.number(),
    speedControl: v.number(),
    acceleration: v.number(),
    braking: v.number(),
    highSpeed: v.number(),
    timeOfDay: v.number(),
    distraction: v.number(),
    speedingSeconds: v.number(),
    phonePickups: v.number(),
    habits: v.array(v.union(v.null(), v.literal("good"), v.literal("dangerous"))),
  }),
);

export const summaryFields = {
  startedAt: v.number(),
  endedAt: v.number(),
  lastSampleAt: v.number(),
  utcOffsetMinutes: v.union(v.number(), v.null()),
  adapter: v.string(),
  distanceMiles: v.union(v.number(), v.null()),
  score: scoreFields,
  places: v.union(v.null(), v.object({ start: v.union(v.string(), v.null()), end: v.union(v.string(), v.null()) })),
};

export default defineSchema({
  // One per ended trip, under 1 KB. No field can hold samples.
  trips: defineTable({
    // Auth is out of scope in the spike: the caller passes its user id as an argument.
    userId: v.string(),
    tripId: v.string(),
    // Commit timestamp of the last change: the restore cursor's order.
    changedAt: v.commitTs(),
    // Counts edits, for the edit rule. 1 after the first upload.
    version: v.number(),
    // SHA-256 of the first upload's file. Kept after the file expires or the trip is deleted,
    // so a repeat of the first upload still gets its first answer.
    uploadHash: v.string(),
    ...summaryFields,
    samples: v.union(
      v.null(),
      v.object({
        file: v.id("_storage"),
        bytes: v.number(),
        count: v.number(),
        eventCount: v.number(),
        encoding: v.number(),
        expiresAt: v.number(),
      }),
    ),
    deletedAt: v.union(v.number(), v.null()),
  })
    .index("by_user_trip", ["userId", "tripId"])
    .index("by_user_changed", ["userId", "changedAt"])
    .index("by_user_started", ["userId", "startedAt"])
    .index("by_expiry", ["samples.expiresAt"]),

  // One per driver: the derived rolling score, and for the "cheap" method the compact window.
  users: defineTable({
    userId: v.string(),
    rollingScore: v.union(v.null(), v.number()),
    // [startedAt, score, six sub-scores, speedingSeconds, phonePickups] per trip in the last 30 days.
    window: v.optional(v.array(v.array(v.number()))),
  }).index("by_user", ["userId"]),
});
