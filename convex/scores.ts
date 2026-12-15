import { TableAggregate } from "@convex-dev/aggregate";
import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { components } from "./_generated/api";
import type { DataModel, Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { currentPlayer, ensurePlayer, findGuest, nameOf } from "./players";

const MAX_SCORE = 10_000_000;
const MAX_DISTANCE = 1_000_000;

/** Every run, sorted by score: total runs and the average score. */
const runs = new TableAggregate<{
  Key: number;
  DataModel: DataModel;
  TableName: "scores";
}>(components.leaderboard, {
  sortKey: (doc) => doc.score,
  sumValue: (doc) => doc.score,
});

/** Each player's best run, sorted by score: the public ranking. */
const players = new TableAggregate<{
  Key: number;
  DataModel: DataModel;
  TableName: "bests";
}>(components.playerRanks, {
  sortKey: (doc) => doc.score,
});

/** Players with a strictly higher best, plus one. Ties share a rank. */
async function playerRank(ctx: QueryCtx, score: number) {
  return (await players.count(ctx, { bounds: { lower: { key: score, inclusive: false } } })) + 1;
}

/** Insert or raise a player's best, keeping the playerRanks aggregate in step. */
async function recordBest(ctx: MutationCtx, run: { userId: Id<"users">; score: number; distance: number }) {
  const current = await ctx.db
    .query("bests")
    .withIndex("by_user", (q) => q.eq("userId", run.userId))
    .unique();
  if (!current) {
    const id = await ctx.db.insert("bests", run);
    await players.insert(ctx, (await ctx.db.get(id))!);
    return true;
  }
  if (run.score <= current.score) return false;
  await ctx.db.patch(current._id, { score: run.score, distance: run.distance });
  await players.replace(ctx, current, (await ctx.db.get(current._id))!);
  return true;
}

export const submitRun = mutation({
  args: { score: v.number(), distance: v.number(), guestKey: v.optional(v.string()) },
  returns: v.object({ rank: v.number(), best: v.boolean(), name: v.string() }),
  handler: async (ctx, { guestKey, ...args }) => {
    if (!Number.isInteger(args.score) || args.score < 0 || args.score > MAX_SCORE) throw new Error("Invalid score");
    if (!Number.isInteger(args.distance) || args.distance < 0 || args.distance > MAX_DISTANCE) throw new Error("Invalid distance");
    // Signed in, or a guest: a guest gets a random name on the first run.
    const userId = await ensurePlayer(ctx, guestKey);
    const id = await ctx.db.insert("scores", { userId, ...args });
    await runs.insert(ctx, (await ctx.db.get(id))!);
    const best = await recordBest(ctx, { userId, ...args });
    const mine = await ctx.db
      .query("bests")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    return { rank: await playerRank(ctx, mine!.score), best, name: await nameOf(ctx, userId) };
  },
});

/** One-off: build player bests from runs saved before the public ranking existed. */
export const backfillBests = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    let n = 0;
    for await (const run of ctx.db.query("scores")) {
      if (await recordBest(ctx, { userId: run.userId, score: run.score, distance: run.distance })) n++;
    }
    return n;
  },
});

const row = v.object({
  rank: v.number(),
  userId: v.id("users"),
  username: v.string(),
  score: v.number(),
  distance: v.number(),
});

/** The public leaderboard: top players by best run. No sign-in needed. */
export const top = query({
  args: {},
  returns: v.object({ players: v.number(), rows: v.array(row) }),
  handler: async (ctx) => {
    const { page } = await players.paginate(ctx, { order: "desc", pageSize: 10 });
    const rows = [];
    for (const item of page) {
      const doc = (await ctx.db.get(item.id)) as Doc<"bests"> | null;
      if (!doc) continue;
      rows.push({
        rank: await playerRank(ctx, doc.score),
        userId: doc.userId,
        username: await nameOf(ctx, doc.userId),
        score: doc.score,
        distance: doc.distance,
      });
    }
    return { players: await players.count(ctx), rows };
  },
});

/** Totals for everyone, and the signed-in player's own rank. */
export const stats = query({
  args: { guestKey: v.optional(v.string()) },
  returns: v.object({
    runs: v.number(),
    players: v.number(),
    average: v.number(),
    mine: v.union(
      v.null(),
      v.object({
        userId: v.id("users"),
        username: v.string(),
        best: v.number(),
        distance: v.number(),
        rank: v.number(),
        runs: v.number(),
        topPercent: v.number(),
        next: v.union(v.null(), v.object({ username: v.string(), score: v.number(), gap: v.number() })),
      }),
    ),
  }),
  handler: async (ctx, { guestKey }) => {
    const totalRuns = await runs.count(ctx);
    const totalPlayers = await players.count(ctx);
    const average = totalRuns === 0 ? 0 : Math.round((await runs.sum(ctx)) / totalRuns);
    const base = { runs: totalRuns, players: totalPlayers, average };
    const userId = await currentPlayer(ctx, guestKey);
    if (userId === null) return { ...base, mine: null };
    const best = await ctx.db
      .query("bests")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (!best) return { ...base, mine: null };
    const rank = await playerRank(ctx, best.score);
    // The closest best above mine is the spot to beat.
    const above = await players.paginate(ctx, {
      bounds: { lower: { key: best.score, inclusive: false } },
      order: "asc",
      pageSize: 1,
    });
    let next = null;
    if (above.page.length) {
      const doc = (await ctx.db.get(above.page[0].id)) as Doc<"bests"> | null;
      if (doc) next = { username: await nameOf(ctx, doc.userId), score: doc.score, gap: doc.score - best.score + 1 };
    }
    const myRuns = (
      await ctx.db
        .query("scores")
        .withIndex("by_user_score", (q) => q.eq("userId", userId))
        .take(1000)
    ).length;
    return {
      ...base,
      mine: {
        userId,
        username: await nameOf(ctx, userId),
        best: best.score,
        distance: best.distance,
        rank,
        runs: myRuns,
        topPercent: Math.max(1, Math.ceil((rank / Math.max(1, totalPlayers)) * 100)),
        next,
      },
    };
  },
});

/**
 * After a guest signs in with a passkey, move the guest's runs and best onto the account,
 * so nothing is lost, and remove the guest.
 */
export const claimGuest = mutation({
  args: { guestKey: v.string() },
  returns: v.number(),
  handler: async (ctx, { guestKey }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Sign in first.");
    const guest = await findGuest(ctx, guestKey);
    if (!guest || guest._id === userId) return 0;
    let moved = 0;
    const guestRuns = await ctx.db
      .query("scores")
      .withIndex("by_user_score", (q) => q.eq("userId", guest._id))
      .collect();
    for (const run of guestRuns) {
      await ctx.db.patch(run._id, { userId });
      await runs.replace(ctx, run, (await ctx.db.get(run._id))!);
      moved++;
    }
    const best = await ctx.db
      .query("bests")
      .withIndex("by_user", (q) => q.eq("userId", guest._id))
      .unique();
    if (best) {
      await players.delete(ctx, best);
      await ctx.db.delete(best._id);
      await recordBest(ctx, { userId, score: best.score, distance: best.distance });
    }
    // Keep the better of each level result.
    if (guest.levels?.length) {
      const mine = (await ctx.db.get(userId))?.levels ?? [];
      const merged = new Map(mine.map((l) => [l.level, l]));
      for (const l of guest.levels) {
        const m = merged.get(l.level);
        merged.set(l.level, m ? { level: l.level, score: Math.max(m.score, l.score), time: Math.min(m.time, l.time) } : l);
      }
      await ctx.db.patch(userId, { levels: [...merged.values()].sort((a, b) => a.level - b.level) });
    }
    await ctx.db.delete(guest._id);
    return moved;
  },
});

/** Moderation: take a player and all their runs off the board (run from the dashboard or CLI). */
export const removePlayer = internalMutation({
  args: { userId: v.id("users") },
  returns: v.number(),
  handler: async (ctx, { userId }) => {
    const all = await ctx.db
      .query("scores")
      .withIndex("by_user_score", (q) => q.eq("userId", userId))
      .collect();
    for (const run of all) {
      await runs.delete(ctx, run);
      await ctx.db.delete(run._id);
    }
    const best = await ctx.db
      .query("bests")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (best) {
      await players.delete(ctx, best);
      await ctx.db.delete(best._id);
    }
    const user = await ctx.db.get(userId);
    if (user?.guestHash) await ctx.db.delete(userId);
    return all.length;
  },
});
