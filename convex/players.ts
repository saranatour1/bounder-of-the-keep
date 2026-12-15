import { getAuthUserId } from "@convex-dev/auth/server";
import { components } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { rateLimiter } from "./limits";

/**
 * Players are either signed in with a passkey, or guests. A guest's browser keeps a random
 * secret key; the server stores only its SHA-256 hash and gives the guest a random name.
 */

const ADJECTIVES = [
  "Bold", "Brisk", "Merry", "Sly", "Stout", "Swift", "Gallant", "Nimble", "Plucky", "Rusty",
  "Jolly", "Dapper", "Gentle", "Hasty", "Lucky", "Mighty", "Quiet", "Rowdy", "Sturdy", "Wily",
];
const NOUNS = [
  "Squire", "Turnip", "Herald", "Falconer", "Jester", "Miller", "Tinker", "Archer", "Friar", "Mason",
  "Baker", "Bard", "Cooper", "Pilgrim", "Ranger", "Scribe", "Shepherd", "Smith", "Warden", "Weaver",
];

export function randomName() {
  const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];
  return `${pick(ADJECTIVES)} ${pick(NOUNS)} ${10 + Math.floor(Math.random() * 90)}`;
}

export const MAX_NAME = 24;

/** Trim a chosen name and check it, or return why it can't be used. */
export function cleanName(raw: string): { name: string } | { error: string } {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < 2) return { error: "Use at least 2 characters." };
  if ([...name].length > MAX_NAME) return { error: `Use at most ${MAX_NAME} characters.` };
  if (/[\p{C}<>]/u.test(name)) return { error: "Use letters, numbers and simple punctuation." };
  return { name };
}

async function hashKey(key: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function validKey(key: string | undefined): key is string {
  return typeof key === "string" && /^[A-Za-z0-9-]{32,80}$/.test(key);
}

export async function findGuest(ctx: QueryCtx, guestKey: string | undefined) {
  if (!validKey(guestKey)) return null;
  const guestHash = await hashKey(guestKey);
  return await ctx.db
    .query("users")
    .withIndex("by_guest", (q) => q.eq("guestHash", guestHash))
    .unique();
}

/** The current player: the passkey account if signed in, otherwise the guest, if any. */
export async function currentPlayer(ctx: QueryCtx, guestKey: string | undefined): Promise<Id<"users"> | null> {
  const userId = await getAuthUserId(ctx);
  if (userId !== null) return userId;
  return (await findGuest(ctx, guestKey))?._id ?? null;
}

/** Like currentPlayer, but makes a guest with a random name on the first run. */
export async function ensurePlayer(ctx: MutationCtx, guestKey: string | undefined): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (userId !== null) return userId;
  if (!validKey(guestKey)) throw new Error("Missing player key");
  const existing = await findGuest(ctx, guestKey);
  if (existing) return existing._id;
  await rateLimiter.limit(ctx, "newGuest", { throws: true });
  return await ctx.db.insert("users", { name: randomName(), named: false, guestHash: await hashKey(guestKey) });
}

export async function nameOf(ctx: QueryCtx, userId: Id<"users">) {
  const user = await ctx.db.get(userId);
  if (user?.name) return user.name;
  return (await ctx.runQuery(components.authUsername.public.getUsername, { userId })) ?? "A traveler";
}
