import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({}),
  // One row per finished run. The leaderboard aggregate sorts these by score.
  scores: defineTable({
    userId: v.id("users"),
    score: v.number(),
    level: v.number(),
    completed: v.boolean(),
  }).index("by_user_score", ["userId", "score"]),
});
