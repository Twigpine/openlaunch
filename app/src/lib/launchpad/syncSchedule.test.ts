import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CHAIN_KEYS, type ChainKey } from "../chainKeys.ts";
import { SYNC_ACTIVE_S, SYNC_BEHIND_BLOCKS, SYNC_QUIET_S, syncWaits } from "./syncSchedule.ts";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n");
/** Blocks a second, rounded up (config.ts: Base 2 s, Robinhood Chain and Elysium about 0.1 s, Arc 0.5 s). */
const BLOCKS_PER_S: Record<ChainKey, number> = { base: 0.5, robinhood: 10, arc: 2, elysium: 10 };
const LAG_ALERT: Record<ChainKey, number> = { base: 200, robinhood: 4000, arc: 800, elysium: 4000 };
const OVERLAP = 50;

test("a quiet chain's wait still fits one log chunk and stays under its lag alert", () => {
  const config = read("../config.ts");
  assert.match(config, /SYNC_CHUNK_BLOCKS = 2000n/);
  assert.match(config, /\{ base: 200, robinhood: 4000, arc: 800, elysium: 4000 \}/);
  for (const chain of CHAIN_KEYS) {
    const blocks = SYNC_QUIET_S[chain] * BLOCKS_PER_S[chain];
    assert.ok(blocks + OVERLAP <= 2000, `${chain}: ${blocks} blocks need a second chunk`);
    assert.ok(blocks < LAG_ALERT[chain], `${chain}: ${blocks} blocks would raise the lag alert`);
  }
});

test("catching up is the shortest wait and quiet the longest, on every chain", () => {
  for (const chain of CHAIN_KEYS) {
    const w = syncWaits(chain);
    assert.ok(w.catchUp > 0 && w.catchUp < w.active && w.active < w.quiet, chain);
    assert.ok(w.active < SYNC_ACTIVE_S, "a tick one full wait after the last start must not miss");
  }
  assert.equal(SYNC_BEHIND_BLOCKS, 2000);
});

test("a chain is claimed before it is polled, and one not due does no chain read and no heal", () => {
  const indexer = read("./indexer.ts");
  const poll = indexer.slice(indexer.indexOf("export async function pollAll()"), indexer.indexOf("/** One chain's heals and backfills"));
  const claim = poll.indexOf("await (inFlight.has(c) ? Promise.resolve(true) : claimChain(c))");
  assert.ok(claim > 0 && claim < poll.indexOf("out[c] = await pollLaunches(c)"));
  assert.match(poll, /if \(wait !== null\) \{\n\s*out\[c\] = \{ status: "skipped", reason: wait \};\n\s*return;/);
  assert.match(indexer, /UPDATE bb_launch_sync_cursor c SET claimed_at = now\(\)\n/, "a claim leaves last_run_at to the run that finishes");
  assert.match(poll, /return publicError\(e, "sync failed"\);/, "a claim that failed is not reported as not due");
  assert.match(read("./loop.ts"), /r\.reason !== NOT_DUE/, "waiting its turn is not worth a warning");
});

test("launches and locker events are read in one call and told apart by address", () => {
  const indexer = read("./indexer.ts");
  assert.match(indexer, /fetchLogsSplit\(joinedFetch\(padEvents\(\[factory, locker\]\), \[padEvents\(factory\), padEvents\(locker\)\]\), from, to\)/);
  assert.match(indexer, /const launchedLogs = padLogs\.filter\(\(l\) => l\.address\.toLowerCase\(\) === factory\.toLowerCase\(\) && l\.eventName === "Launched"\);/);
  assert.match(indexer, /const feeLogs = padLogs\.filter\(\(l\) => l\.address\.toLowerCase\(\) === locker\.toLowerCase\(\)\);/);
});
