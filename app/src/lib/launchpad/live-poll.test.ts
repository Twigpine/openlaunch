import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createLivePoll } from "./live-poll.ts";
import { LIVE_POLL_MS, LIVE_TTL_MS } from "./live-timing.ts";
import { FEED_GAP_MS } from "./toast-queue.ts";

/** A poll whose runs end only when the test says so. */
function harness() {
  const open: (() => void)[] = [];
  const state = { runs: 0, visible: true };
  const poll = createLivePoll(() => { state.runs++; return new Promise<void>((r) => open.push(r)); }, () => state.visible);
  return { state, poll, finish: async () => { open.shift()!(); await new Promise((r) => setImmediate(r)); } };
}

test("the timer's tick is dropped while a poll runs, and the next one polls again", async () => {
  const h = harness();
  void h.poll();
  void h.poll();
  await h.finish();
  assert.equal(h.state.runs, 1);
  void h.poll();
  assert.equal(h.state.runs, 2);
});

test("a poll asked for during another runs once, right after it", async () => {
  const h = harness();
  void h.poll();
  void h.poll(true);
  void h.poll(true);
  assert.equal(h.state.runs, 1);
  await h.finish();
  assert.equal(h.state.runs, 2);
  await h.finish();
  assert.equal(h.state.runs, 2, "two requests, one more poll");
});

test("a hidden tab never polls, not even for a poll already asked for", async () => {
  const h = harness();
  h.state.visible = false;
  await h.poll(true);
  assert.equal(h.state.runs, 0);
  h.state.visible = true;
  void h.poll();
  void h.poll(true);
  h.state.visible = false;
  await h.finish();
  assert.equal(h.state.runs, 1);
});

test("a refresh dropped while the tab was hidden is made up for when it is seen again during a poll", async () => {
  const h = harness();
  void h.poll();
  h.state.visible = false;
  await h.poll(true); // the transaction's own refresh
  h.state.visible = true;
  void h.poll(true); // the visibility handler
  await h.finish();
  assert.equal(h.state.runs, 2);
  const provider = readFileSync(new URL("../../components/launchpad/LiveProvider.tsx", import.meta.url), "utf8");
  assert.match(provider, /const onVis = \(\) => void tick\(true\);/);
});

test("a run that throws does not stop later polls", async () => {
  let runs = 0;
  const poll = createLivePoll(async () => { if (++runs === 1) throw new Error("offline"); }, () => true);
  await assert.rejects(poll());
  await poll();
  assert.equal(runs, 2);
});

test("each poll finds data newer than the last, and one lost poll is not missed activity", () => {
  assert.ok(LIVE_TTL_MS < LIVE_POLL_MS);
  assert.ok(FEED_GAP_MS > 2 * LIVE_POLL_MS + 10_000, "two intervals plus a slow answer");
});
