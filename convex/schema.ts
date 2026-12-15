import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({}),
  // One row per finished run. The leaderboard aggregate sorts these by score.
  scores: defineTable({
    userId: v.id("users"),
    score: v.number(),
    distance: v.number(),
  }).index("by_user_score", ["userId", "score"]),
  // Each player's best run, one row per player. The playerRanks aggregate ranks these.
  bests: defineTable({
    userId: v.id("users"),
    score: v.number(),
    distance: v.number(),
  }).index("by_user", ["userId"]),
});
