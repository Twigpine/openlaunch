import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, beforeEach, test } from "node:test";
import { getMock, resetMock } from "../db-mock.ts";
import { LIVE_TTL_MS } from "./live-timing.ts";
import { forgetLiveIfNew, liveFeed, liveList, livePosts, liveTotals } from "./liveCache.ts";
import { forgetFeedPosts } from "./postsServer.ts";
import { clearMemo, forgetMemoPrefix, memo } from "./memo.ts";

// the stock registries and prices the reads load on the side: never from the network here
const realFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("no network in tests"); };
after(() => { globalThis.fetch = realFetch; });

let queries: string[];
beforeEach(() => {
  resetMock();
  clearMemo();
  queries = [];
  getMock().query = async (sql) => { queries.push(sql); return []; };
});
/** How many queries a read made. */
const cost = async (read: () => Promise<unknown>) => { const before = queries.length; await read(); return queries.length - before; };

test("a page load and a poll share one read of the feed and the totals for the TTL", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  await Promise.all([liveFeed(2500), liveTotals(2500)]);
  t.mock.timers.tick(LIVE_TTL_MS - 1);
  assert.equal(await cost(() => liveFeed(2500)), 0);
  assert.equal(await cost(() => liveTotals(2500)), 0);
  t.mock.timers.tick(1);
  assert.ok((await cost(() => liveFeed(2500))) > 0);
  assert.ok((await cost(() => liveTotals(2500))) > 0);
});

test("the river's longer feed and each list view have entries of their own", async () => {
  await liveFeed(2500);
  assert.ok((await cost(() => liveFeed(2500, 100))) > 0);
  const base = { sort: "live", window: "all", chain: null, filter: null, mcap: "filtered", limit: 40, ethUsd: 2500 } as const;
  await liveList(base);
  assert.equal(await cost(() => liveList({ ...base })), 0);
  for (const other of [{ sort: "new" }, { window: "24h" }, { chain: "base" }, { filter: "stocks" }, { mcap: "all" }, { limit: 80 }]) {
    assert.ok((await cost(() => liveList({ ...base, ...other } as Parameters<typeof liveList>[0]))) > 0, JSON.stringify(other));
  }
});

test("anything new indexed drops the live reads at once, and an empty scan keeps them", async () => {
  await liveFeed(2500);
  await livePosts();
  assert.equal(forgetLiveIfNew({ launches: 0, swaps: 0, fees: 0, boosts: 0 }), false);
  assert.equal(forgetLiveIfNew({}), false, "a skipped scan has no counts");
  assert.equal(await cost(() => liveFeed(2500)), 0);
  for (const kind of ["launches", "swaps", "fees", "boosts"]) {
    assert.equal(forgetLiveIfNew({ [kind]: 1 }), true);
    assert.ok((await cost(() => liveFeed(2500))) > 0, kind);
  }
  assert.equal(await cost(() => livePosts()), 0, "posts are not indexed from the chain");
});

test("a post written or hidden drops every cached page of the feed, not only the first", async () => {
  await livePosts();
  await livePosts(30);
  await liveFeed(2500);
  assert.equal(await cost(() => livePosts(30)), 0);
  forgetFeedPosts();
  assert.ok((await cost(() => livePosts())) > 0);
  assert.ok((await cost(() => livePosts(30))) > 0);
  assert.equal(await cost(() => liveFeed(2500)), 0, "trades are not posts");
});

test("a database error is not cached", async () => {
  // the feed's own reads alone: the ones it starts in the background outlive this test
  getMock().query = async (sql) => { if (/FROM bb_launch(es|_swaps)/.test(sql)) throw new Error("db down"); return []; };
  await assert.rejects(liveFeed(2500), /db down/);
  getMock().query = async (sql) => { queries.push(sql); return []; };
  assert.deepEqual(await liveFeed(2500), []);
});

test("forgetting a prefix leaves other keys, and a read still running keeps its callers", async () => {
  let finish!: (v: string) => void;
  const running = memo("live:a", 60_000, () => new Promise<string>((r) => (finish = r)));
  await memo("other", 60_000, async () => 1);
  forgetMemoPrefix("live:");
  assert.equal(await memo("live:a", 60_000, async () => "fresh"), "fresh");
  finish("old");
  assert.equal(await running, "old");
  assert.equal(await memo("live:a", 60_000, async () => "again"), "fresh", "the old read does not replace the fresh one");
  assert.equal(await memo("other", 60_000, async () => 2), 1);
});

test("every page load and live endpoint reads through the shared entries, and writes drop them", () => {
  const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  for (const path of ["app/layout.tsx", "app/(home)/page.tsx", "app/api/launch/live/route.ts", "app/api/launch/feed/route.ts", "components/launchpad/ChainLanding.tsx"]) {
    assert.doesNotMatch(read(path), /\b(getLaunchFeed|getLaunchTotals|getTrending|listLaunchesPage|listFeed)\(/, path);
  }
  assert.match(read("app/api/launch/sync/route.ts"), /forgetLiveIfNew\(r\)/);
  assert.match(read("lib/launchpad/loop.ts"), /forgetLiveIfNew\(r\)/);
  assert.equal(read("lib/launchpad/postsServer.ts").match(/^.*\bforgetFeedPosts\(\);/gm)?.length, 3, "a new post, a reported one hidden, a moderated one");
  for (const panel of ["TradePanel", "LaunchForm", "CollectPanel"]) {
    const src = read(`components/launchpad/${panel}.tsx`);
    assert.ok(src.lastIndexOf("refreshLive();") > src.lastIndexOf("/api/launch/sync?"), `${panel} asks for a poll once its transaction is indexed`);
  }
});
