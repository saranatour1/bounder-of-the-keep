import { TableAggregate } from "@convex-dev/aggregate";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { components } from "./_generated/api";
import type { DataModel, Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { rateLimiter } from "./limits";
import { currentPlayer, ensurePlayer, findGuest, nameOf } from "./players";

const MAX_SCORE = 10_000_000;
const MAX_DISTANCE = 1_000_000;

/**
 * What a real run can add up to. Rolling gives 10 points a metre. Everything else (hoops
 * and stomps at a ×5 combo, extra balls, checkpoints) came to under 300 points a metre on
 * 1,500 generated courses with every pickup taken, so 320 a metre plus a little leaves room.
 * The fastest the ball goes is about 9.4 m/s, in the rush twist.
 */
const POINTS_PER_METRE = 10;
const MAX_POINTS_PER_METRE = 320;
const POINTS_SLACK = 6_000;
const MAX_METRES_PER_SECOND = 10;

/** Why a posted run can't be real, or null if it could be. */
export function implausibleRun(run: { score: number; distance: number; time: number }): string | null {
  const { score, distance, time } = run;
  if (!Number.isInteger(score) || score < 0 || score > MAX_SCORE) return "Invalid score";
  if (!Number.isInteger(distance) || distance < 0 || distance > MAX_DISTANCE) return "Invalid distance";
  if (!Number.isFinite(time) || time < 0 || time > 24 * 60 * 60) return "Invalid time";
  if (distance > time * MAX_METRES_PER_SECOND + 5) return "Run too fast";
  if (score < distance * POINTS_PER_METRE - 20) return "Score too low for the distance";
  if (score > distance * MAX_POINTS_PER_METRE + POINTS_SLACK) return "Score too high for the distance";
  return null;
}
/** Rows touched per mutation when moving or removing a player's runs; the rest is scheduled. */
const BATCH = 200;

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

/**
 * Insert or raise a player's best, keeping the playerRanks aggregate in step, and add
 * `runs` to the player's run count. Returns whether the best went up.
 */
async function recordBest(
  ctx: MutationCtx,
  run: { userId: Id<"users">; score: number; distance: number; runs: number },
) {
  const current = await ctx.db
    .query("bests")
    .withIndex("by_user", (q) => q.eq("userId", run.userId))
    .unique();
  if (!current) {
    const id = await ctx.db.insert("bests", run);
    await players.insert(ctx, (await ctx.db.get(id))!);
    return true;
  }
  const runCount = (current.runs ?? 0) + run.runs;
  if (run.score <= current.score) {
    // The ranking key (score) is unchanged, so the aggregate needs no update.
    await ctx.db.patch(current._id, { runs: runCount });
    return false;
  }
  await ctx.db.patch(current._id, { score: run.score, distance: run.distance, runs: runCount });
  await players.replace(ctx, current, (await ctx.db.get(current._id))!);
  return true;
}

export const submitRun = mutation({
  args: { score: v.number(), distance: v.number(), time: v.number(), guestKey: v.optional(v.string()) },
  returns: v.object({ rank: v.number(), best: v.boolean(), name: v.string() }),
  handler: async (ctx, { guestKey, time, ...args }) => {
    // Checked before anything is written, so a made-up run never creates a guest either.
    const why = implausibleRun({ ...args, time });
    if (why) throw new ConvexError(why);
    // Signed in, or a guest: a guest gets a random name on the first run.
    const userId = await ensurePlayer(ctx, guestKey);
    await rateLimiter.limit(ctx, "submitRun", { key: userId, throws: true });
    const id = await ctx.db.insert("scores", { userId, ...args });
    await runs.insert(ctx, (await ctx.db.get(id))!);
    const best = await recordBest(ctx, { userId, ...args, runs: 1 });
    const mine = await ctx.db
      .query("bests")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    return { rank: await playerRank(ctx, mine!.score), best, name: await nameOf(ctx, userId) };
  },
});

/**
 * One-off: fill in the run count on bests saved before it was stored there. Goes through
 * the table a page at a time and schedules itself for the next page.
 */
export const backfillRunCounts = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.null(),
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query("bests").paginate({ numItems: 20, cursor: cursor ?? null });
    for (const best of page.page) {
      if (best.runs !== undefined) continue;
      let n = 0;
      for await (const _ of ctx.db
        .query("scores")
        .withIndex("by_user_score", (q) => q.eq("userId", best.userId))) n++;
      await ctx.db.patch(best._id, { runs: n });
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.scores.backfillRunCounts, { cursor: page.continueCursor });
    return null;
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
    return {
      ...base,
      mine: {
        userId,
        username: await nameOf(ctx, userId),
        best: best.score,
        distance: best.distance,
        rank,
        runs: best.runs ?? 0,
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
    // Runs move in batches; a long history finishes in scheduled follow-ups.
    const moved = await moveRunBatch(ctx, guest._id, userId);
    if (moved === BATCH) await ctx.scheduler.runAfter(0, internal.scores.moveRuns, { from: guest._id, to: userId });
    const best = await ctx.db
      .query("bests")
      .withIndex("by_user", (q) => q.eq("userId", guest._id))
      .unique();
    if (best) {
      await players.delete(ctx, best);
      await ctx.db.delete(best._id);
      await recordBest(ctx, { userId, score: best.score, distance: best.distance, runs: best.runs ?? 0 });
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

/** Move up to BATCH runs from one player to another, keeping the runs aggregate in step. */
async function moveRunBatch(ctx: MutationCtx, from: Id<"users">, to: Id<"users">) {
  const batch = await ctx.db
    .query("scores")
    .withIndex("by_user_score", (q) => q.eq("userId", from))
    .take(BATCH);
  for (const run of batch) {
    await ctx.db.patch(run._id, { userId: to });
    await runs.replace(ctx, run, (await ctx.db.get(run._id))!);
  }
  return batch.length;
}

/** Follow-up for claimGuest: keeps moving runs until none are left. */
export const moveRuns = internalMutation({
  args: { from: v.id("users"), to: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { from, to }) => {
    if ((await moveRunBatch(ctx, from, to)) === BATCH) {
      await ctx.scheduler.runAfter(0, internal.scores.moveRuns, { from, to });
    }
    return null;
  },
});

/** Moderation: take a player and all their runs off the board (run from the dashboard or CLI). */
export const removePlayer = internalMutation({
  args: { userId: v.id("users") },
  returns: v.number(),
  handler: async (ctx, { userId }) => {
    const batch = await ctx.db
      .query("scores")
      .withIndex("by_user_score", (q) => q.eq("userId", userId))
      .take(BATCH);
    for (const run of batch) {
      await runs.delete(ctx, run);
      await ctx.db.delete(run._id);
    }
    // A long history is removed in batches: this call schedules itself for the rest.
    if (batch.length === BATCH) {
      await ctx.scheduler.runAfter(0, internal.scores.removePlayer, { userId });
      return batch.length;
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
    return batch.length;
  },
});
