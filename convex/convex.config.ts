import { defineApp } from "convex/server";
import { v } from "convex/values";
import auth from "@convex-dev/auth/convex.config.js";
import authPasskey from "@convex-dev/auth/components/passkey/convex.config.js";
import authUsername from "@convex-dev/auth/components/username/convex.config.js";
import aggregate from "@convex-dev/aggregate/convex.config.js";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
import staticHosting from "@convex-dev/static-hosting/convex.config";

const app = defineApp({
  // The static site owns the root URL; any HTTP routes of the app live under /api.
  httpPrefix: "/api",
  env: {
    PASSKEY_RP_ID: v.optional(v.string()),
    PASSKEY_ORIGIN: v.optional(v.string()), // comma-separated for several origins
  },
});
app.use(auth);
app.use(authPasskey);
app.use(authUsername);
app.use(aggregate, { name: "leaderboard" });
app.use(aggregate, { name: "playerRanks" });
app.use(rateLimiter);
app.use(staticHosting, { httpPrefix: "/" });
export default app;
