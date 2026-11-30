import { test } from "node:test";
import assert from "node:assert/strict";
import { SYNCED_FOREVER } from "./holders.ts";
import { historyComplete } from "./holdersServer.ts";

test("holder history is complete only at the SYNCED_FOREVER marker", () => {
  assert.equal(historyComplete(null), false, "an unstarted backfill is not complete");
  assert.equal(historyComplete(100n), false, "a launch-block cursor is not complete");
  assert.equal(historyComplete(1_000_101n), false, "an intermediate block far past the launch is still partial");
  assert.equal(historyComplete(SYNCED_FOREVER), true, "the indexer's sentinel is the only completion evidence");
});
