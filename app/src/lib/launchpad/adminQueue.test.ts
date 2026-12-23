import assert from "node:assert/strict";
import test from "node:test";
import { readReportedQueue } from "./adminQueue.ts";

const fakeFetch = (res: Response | (() => Promise<Response>)): typeof fetch =>
  (async () => (typeof res === "function" ? res() : res)) as unknown as typeof fetch;

test("readReportedQueue accepts a successful JSON queue", async () => {
  const posts = [{ id: 7, chain: "base", token: "0xabc", wallet: "0xdef", parent_id: null, body: "spam", tag: null, created_at: "2026-01-01T00:00:00.000Z", reports: 3, hidden: false, symbol: "A", name: "A" }];
  const result = await readReportedQueue(fakeFetch(new Response(JSON.stringify({ posts }), { status: 200 })));
  assert.equal(result.error, null);
  assert.deepEqual(result.posts, posts);
});

test("a 502 JSON outage is shown as the server's message, not as an empty queue", async () => {
  const result = await readReportedQueue(fakeFetch(new Response(JSON.stringify({ error: "could not load reported posts" }), { status: 502 })));
  assert.deepEqual(result, { posts: null, error: "could not load reported posts" });
});

test("a non-JSON body and a dropped connection become retryable UI errors, never unhandled rejections", async () => {
  const html = await readReportedQueue(fakeFetch(new Response("<html>bad gateway</html>", { status: 200 })));
  assert.deepEqual(html, { posts: null, error: "moderation queue returned 200" });

  const offline = await readReportedQueue(fakeFetch(async () => { throw new Error("network down"); }));
  assert.deepEqual(offline, { posts: null, error: "network down" });
});
