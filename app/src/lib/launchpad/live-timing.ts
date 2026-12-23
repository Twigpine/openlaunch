/** How fresh live data is (pure: the browser, the server and the tests all read these). */

/** How often an open, visible tab asks /api/launch/live. */
export const LIVE_POLL_MS = 15_000;
/**
 * How long a machine reuses one live read for every poll and page load (liveCache.ts). Shorter than a poll, so each poll
 * shows newer data than the last one.
 */
export const LIVE_TTL_MS = 10_000;
