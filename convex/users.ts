import { internalMutation, mutation, query } from "./_generated/server";
import { cleanName, currentPlayer, ensurePlayer, findGuest, nameOf } from "./players";
import { components } from "./_generated/api";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { rateLimiter } from "./limits";

export const createUser = internalMutation({
  args: {
    method: v.object({ name: v.literal("usernamePasskey"), profile: v.object({}) }),
  },
  returns: v.id("users"),
  handler: async (ctx) => {
    return await ctx.db.insert("users", {});
  },
});

/** The signed-in player's username, or null when signed out. */
export const me = query({
  args: {},
  returns: v.union(v.null(), v.object({ username: v.union(v.string(), v.null()) })),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const username = await ctx.runQuery(components.authUsername.public.getUsername, { userId });
    return { username: username ?? null };
  },
});

/** Who is playing: a passkey account, a guest with a random or chosen name, or nobody yet. */
export const player = query({
  args: { guestKey: v.optional(v.string()) },
  returns: v.union(
    v.null(),
    v.object({ name: v.string(), guest: v.boolean(), named: v.boolean() }),
  ),
  handler: async (ctx, { guestKey }) => {
    const userId = await getAuthUserId(ctx);
    if (userId !== null) return { name: await nameOf(ctx, userId), guest: false, named: true };
    const guest = await findGuest(ctx, guestKey);
    if (!guest) return null;
    return { name: guest.name ?? "A traveler", guest: true, named: guest.named ?? false };
  },
});

/** A guest picks their own name instead of the random one. */
export const renameGuest = mutation({
  args: { guestKey: v.string(), name: v.string() },
  returns: v.union(v.object({ ok: v.literal(true), name: v.string() }), v.object({ ok: v.literal(false), error: v.string() })),
  handler: async (ctx, { guestKey, name }) => {
    const checked = cleanName(name);
    if ("error" in checked) return { ok: false as const, error: checked.error };
    const guest = await findGuest(ctx, guestKey);
    if (!guest) return { ok: false as const, error: "Finish a run first." };
    await ctx.db.patch(guest._id, { name: checked.name, named: true });
    return { ok: true as const, name: checked.name };
  },
});

const levelBest = v.object({ level: v.number(), score: v.number(), time: v.number() });
export const LEVEL_COUNT = 5;

/** The player's best result on each level they've cleared. */
export const levelProgress = query({
  args: { guestKey: v.optional(v.string()) },
  returns: v.array(levelBest),
  handler: async (ctx, { guestKey }) => {
    const userId = await currentPlayer(ctx, guestKey);
    if (userId === null) return [];
    return (await ctx.db.get(userId))?.levels ?? [];
  },
});

/** Record a cleared level: keeps the higher score and, separately, the faster time. */
export const clearLevel = mutation({
  args: { guestKey: v.optional(v.string()), level: v.number(), score: v.number(), time: v.number() },
  returns: v.object({ newBest: v.boolean() }),
  handler: async (ctx, { guestKey, level, score, time }) => {
    if (!Number.isInteger(level) || level < 0 || level >= LEVEL_COUNT) throw new Error("Unknown level");
    if (!Number.isInteger(score) || score < 0 || score > 10_000_000) throw new Error("Invalid score");
    if (!Number.isInteger(time) || time < 1 || time > 86_400) throw new Error("Invalid time");
    const userId = await ensurePlayer(ctx, guestKey);
    await rateLimiter.limit(ctx, "clearLevel", { key: userId, throws: true });
    const user = await ctx.db.get(userId);
    const list = user?.levels ?? [];
    // Levels open in order: clearing one needs the one before it.
    if (level > 0 && !list.some((l) => l.level === level - 1)) throw new Error("Level locked");
    const prev = list.find((l) => l.level === level);
    const next = prev
      ? { level, score: Math.max(prev.score, score), time: Math.min(prev.time, time) }
      : { level, score, time };
    await ctx.db.patch(userId, { levels: [...list.filter((l) => l.level !== level), next].sort((a, b) => a.level - b.level) });
    return { newBest: !prev || score > prev.score || time < prev.time };
  },
});
