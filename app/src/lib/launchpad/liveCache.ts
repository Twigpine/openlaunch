import "server-only";
import { LIVE_TTL_MS } from "./live-timing";
import { MCAP_POLICY_VERSION } from "./mcap-policy";
import { forgetMemoPrefix, memo } from "./memo";
import { FEED_POSTS_LIMIT, feedPostsKey } from "./posts-paging";
import { listFeed } from "./postsServer";
import { getLaunchFeed, getLaunchTotals, getTrending, listLaunchesPage } from "./queries";

/**
 * The live reads (feed, totals, first list page, trending, posts), shared by every poll and every page load on a machine for
 * LIVE_TTL_MS. The root layout needs the feed and the totals on every page, so without this each page view, most of them
 * bots, ran both queries. What this machine indexes or posts drops them at once; another machine follows within the TTL.
 */
const PREFIX = "live:";

export const liveFeed = (usd: number | null, limit = 24) => memo(`${PREFIX}feed:${limit}`, LIVE_TTL_MS, () => getLaunchFeed(limit, usd));
export const liveTotals = (usd: number | null) => memo(`${PREFIX}totals`, LIVE_TTL_MS, () => getLaunchTotals(usd));
export const liveTrending = (usd: number | null) => memo(`${PREFIX}trending`, LIVE_TTL_MS, () => getTrending(usd));

type FirstPage = Pick<NonNullable<Parameters<typeof listLaunchesPage>[0]>, "sort" | "window" | "chain" | "filter" | "mcap" | "limit" | "ethUsd">;
/** A list's first page. Every option that changes the rows is in the key. */
export function liveList(o: FirstPage) {
  const key = [o.chain ?? "all", o.sort ?? "-", o.window ?? "all", o.filter ?? "-", o.mcap ?? "-", MCAP_POLICY_VERSION, o.limit ?? "-"].join(":");
  return memo(`${PREFIX}list:${key}`, LIVE_TTL_MS, () => listLaunchesPage({ ...o, offset: 0 }));
}

/** The newest posts across all tokens. Writes drop the first page themselves (postsServer.ts). */
export const livePosts = (offset = 0) => memo(feedPostsKey(offset), LIVE_TTL_MS, () => listFeed(FEED_POSTS_LIMIT, offset));

/** After indexing: when it wrote anything new, the next live read on this machine is fresh. */
export function forgetLiveIfNew(r: { launches?: number; swaps?: number; fees?: number; boosts?: number }): boolean {
  if (!((r.launches ?? 0) > 0 || (r.swaps ?? 0) > 0 || (r.fees ?? 0) > 0 || (r.boosts ?? 0) > 0)) return false;
  forgetMemoPrefix(PREFIX);
  return true;
}
