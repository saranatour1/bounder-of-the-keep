import { TableAggregate } from "@convex-dev/aggregate";
import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { components } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";

const MAX_SCORE = 100_000;
const LEVEL_COUNT = 3;

/** Every run, sorted by score: ranks, counts and averages in O(log n). */
const leaderboard = new TableAggregate<{
  Key: number;
  DataModel: DataModel;
  TableName: "scores";
}>(components.leaderboard, {
  sortKey: (doc) => doc.score,
  sumValue: (doc) => doc.score,
});

/** Runs that scored strictly higher, plus one. */
async function rankOf(ctx: Parameters<typeof leaderboard.count>[0], score: number) {
  return (await leaderboard.count(ctx, { bounds: { lower: { key: score, inclusive: false } } })) + 1;
}

export const submitRun = mutation({
  args: { score: v.number(), level: v.number(), completed: v.boolean() },
  returns: v.object({ rank: v.number(), best: v.boolean() }),
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Sign in to save your score.");
    if (!Number.isInteger(args.score) || args.score < 0 || args.score > MAX_SCORE) throw new Error("Invalid score");
    if (!Number.isInteger(args.level) || args.level < 1 || args.level > LEVEL_COUNT) throw new Error("Invalid level");
    const previous = await ctx.db
      .query("scores")
      .withIndex("by_user_score", (q) => q.eq("userId", userId))
      .order("desc")
      .first();
    const id = await ctx.db.insert("scores", { userId, ...args });
    const doc = (await ctx.db.get(id))!;
    await leaderboard.insert(ctx, doc);
    return { rank: await rankOf(ctx, args.score), best: previous === null || args.score > previous.score };
  },
});

export const top = query({
  args: {},
  returns: v.array(
    v.object({
      id: v.id("scores"),
      username: v.string(),
      score: v.number(),
      level: v.number(),
      completed: v.boolean(),
    }),
  ),
  handler: async (ctx) => {
    const { page } = await leaderboard.paginate(ctx, { order: "desc", pageSize: 10 });
    const rows = [];
    for (const item of page) {
      const doc = await ctx.db.get(item.id);
      if (!doc) continue;
      const username = await ctx.runQuery(components.authUsername.public.getUsername, { userId: doc.userId });
      rows.push({ id: doc._id, username: username ?? "A traveler", score: doc.score, level: doc.level, completed: doc.completed });
    }
    return rows;
  },
});

export const stats = query({
  args: {},
  returns: v.object({
    runs: v.number(),
    average: v.number(),
    mine: v.union(v.null(), v.object({ best: v.number(), rank: v.number(), runs: v.number() })),
  }),
  handler: async (ctx) => {
    const runs = await leaderboard.count(ctx);
    const average = runs === 0 ? 0 : Math.round((await leaderboard.sum(ctx)) / runs);
    const userId = await getAuthUserId(ctx);
    if (userId === null) return { runs, average, mine: null };
    const best = await ctx.db
      .query("scores")
      .withIndex("by_user_score", (q) => q.eq("userId", userId))
      .order("desc")
      .first();
    if (!best) return { runs, average, mine: null };
    const myRuns = (
      await ctx.db
        .query("scores")
        .withIndex("by_user_score", (q) => q.eq("userId", userId))
        .take(1000)
    ).length;
    return { runs, average, mine: { best: best.score, rank: await rankOf(ctx, best.score), runs: myRuns } };
  },
});
