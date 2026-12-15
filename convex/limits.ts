import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "./_generated/api";

/**
 * Scores come from the browser, so these limits keep one player (or a script) from
 * flooding the board. A real run takes several seconds, so the limits are generous for
 * people and tight for bots.
 */
export const rateLimiter = new RateLimiter(components.rateLimiter, {
  // Per player: about 10 runs a minute, with a burst of 5.
  submitRun: { kind: "token bucket", rate: 10, period: MINUTE, capacity: 5 },
  // Per player: about 10 level results a minute, with a burst of 5.
  clearLevel: { kind: "token bucket", rate: 10, period: MINUTE, capacity: 5 },
  // For everyone together: new guest players, since each fresh browser key makes one.
  newGuest: { kind: "token bucket", rate: 300, period: HOUR, capacity: 50 },
});
