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

test("the waits the claim compares with, slack taken off", () => {
  const all = Object.fromEntries(CHAIN_KEYS.map((c) => [c, syncWaits(c)]));
  const short = { catchUp: 10, active: 50 };
  assert.deepEqual(all, { base: { ...short, quiet: 290 }, robinhood: { ...short, quiet: 170 }, arc: { ...short, quiet: 290 }, elysium: { ...short, quiet: 170 } });
});

test("fly.toml keeps one machine running for the loop, and its tick fits the schedule", () => {
  const fly = read("../../../fly.toml");
  assert.match(fly, /^\s*LAUNCH_SYNC_LOOP = '1'$/m);
  assert.ok(Number(fly.match(/^\s*min_machines_running = (\d+)$/m)?.[1]) >= 1, "with no machine running nothing is indexed");
  const tick = Number(fly.match(/^\s*LAUNCH_SYNC_INTERVAL_MS = '(\d+)'$/m)?.[1]) / 1000;
  assert.ok(tick >= 5, "loop.ts falls back to its default below 5 s");
  for (const wait of [SYNC_ACTIVE_S, ...Object.values(SYNC_QUIET_S)]) assert.equal(wait % tick, 0, `a ${wait} s wait is a whole number of ${tick} s ticks`);
});
