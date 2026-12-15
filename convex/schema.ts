import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // Passkey players get a row with no fields. Guests, who play without signing in, get a
  // random name and are found by a hash of the secret key their browser keeps.
  users: defineTable({
    name: v.optional(v.string()),
    named: v.optional(v.boolean()),
    guestHash: v.optional(v.string()),
    // Best result for each cleared hand-built level. A handful of entries, so it lives here
    // rather than in a table of its own.
    levels: v.optional(v.array(v.object({ level: v.number(), score: v.number(), time: v.number() }))),
  }).index("by_guest", ["guestHash"]),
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
    // How many runs this player has finished, so "My rank" needn't count their runs.
    runs: v.optional(v.number()),
  }).index("by_user", ["userId"]),
});
