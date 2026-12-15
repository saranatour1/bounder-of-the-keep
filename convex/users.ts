import { internalMutation, mutation, query } from "./_generated/server";
import { cleanName, findGuest, nameOf } from "./players";
import { components } from "./_generated/api";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";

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
