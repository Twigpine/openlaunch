import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import postgres from "postgres";
import { getMock, resetMock } from "../db-mock.ts";
import { syncWaits } from "./syncSchedule.ts";

// Opt-in: the scan claim's SQL on a real PostgreSQL with the app's own schema.sql. The URL must be loopback, with a port and
// no options. Each run creates its own random database and drops only that one.
// RUN_CLAIM_DB_TESTS=1 CLAIM_TEST_DATABASE_URL=postgres://...@127.0.0.1:PORT/postgres
// npx tsx --conditions=react-server --tsconfig tsconfig.test.json --test src/lib/launchpad/claimChain.db.test.ts
test("a chain's scan is claimed once, when it is due", { skip: process.env.RUN_CLAIM_DB_TESTS !== "1" }, async (t) => {
  const endpoint = process.env.CLAIM_TEST_DATABASE_URL;
  assert.ok(endpoint, "CLAIM_TEST_DATABASE_URL is required for the opted-in test");
  const url = new URL(endpoint);
  assert.ok(["postgres:", "postgresql:"].includes(url.protocol) && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && url.port && !url.search && !url.hash,
    "claim tests require an explicit loopback PostgreSQL host and port, without URL options");
  const name = `claim_test_${randomBytes(8).toString("hex")}`;
  const root = postgres(endpoint, { max: 1, onnotice: () => {} });
  url.pathname = `/${name}`;
  const sql = postgres(url.href, { max: 8, onnotice: () => {} }); // connects on its first query
  let created = false;
  t.after(async () => {
    resetMock();
    try {
      await sql.end({ timeout: 5 });
      if (created) await root.unsafe(`DROP DATABASE ${name}`);
    } finally {
      await root.end({ timeout: 5 });
    }
  });
  await root.unsafe(`CREATE DATABASE ${name}`);
  created = true;
  await sql.unsafe(readFileSync(new URL("../../../db/schema.sql", import.meta.url), "utf8"));
  // the app's queries reach the mock as text with "?" for each value: numbered again, they run as they are
  getMock().query = async (text, values) => {
    let n = 0;
    return sql.unsafe(text.replaceAll("?", () => `$${++n}`), values as never[]);
  };
  process.env.NEXT_PUBLIC_LAUNCH_FACTORY = "0x1111111111111111111111111111111111111111";
  process.env.NEXT_PUBLIC_LAUNCH_LOCKER = "0x2222222222222222222222222222222222222222";
  process.env.LAUNCH_DEPLOY_BLOCK = "1";
  const { claimChain } = await import("./indexer.ts");

  /** How many of 20 callers asking at once get the scan. */
  const winners = async () => (await Promise.all(Array.from({ length: 20 }, () => claimChain("base")))).filter(Boolean).length;
  /** The chain's last claim was this many seconds ago. */
  const claimed = (ago: number, o: { behind?: number; error?: string } = {}) => sql`
    UPDATE bb_launch_sync_cursor SET claimed_at = now() - make_interval(secs => ${ago}::float8), last_run_at = now() - interval '1 hour',
           cursor_block = 100000, head_block = ${100000 + (o.behind ?? 2)}, last_error = ${o.error ?? null} WHERE chain_id = 8453`;
  const clear = () => sql`TRUNCATE bb_launch_swaps, bb_launches CASCADE`;
  const trade = (chainId: number, minutesAgo: number) => sql`
    INSERT INTO bb_launch_swaps (chain_id, tx_hash, log_index, token, pool_id, amount0, amount1, sqrt_price_x96, tick, is_buy, block_number, block_time)
    VALUES (${chainId}, '0x1', 0, '0xa', '0xb', 1, 1, 1, 1, true, 1, now() - make_interval(mins => ${minutesAgo}::int))`;
  const w = syncWaits("base");
  const onlyFrom = async (wait: number, what: string, o?: { behind?: number; error?: string }) => {
    await claimed(wait - 3, o);
    assert.equal(await winners(), 0, `${what}: not before its wait`);
    await claimed(wait + 1, o);
    assert.equal(await winners(), 1, `${what}: exactly one caller after it`);
    assert.equal(await winners(), 0, `${what}: taken`);
  };

  await t.test("a chain never claimed", async () => {
    await sql`DELETE FROM bb_launch_sync_cursor WHERE chain_id = 8453`;
    assert.equal(await winners(), 1);
  });
  await t.test("a quiet chain waits longest", () => onlyFrom(w.quiet, "quiet"));
  await t.test("a chain whose last run failed", () => onlyFrom(w.active, "failed", { error: "rpc down" }));
  await t.test("a chain catching up", () => onlyFrom(w.catchUp, "behind", { behind: 2001 }));
  await t.test("2000 blocks behind is not catching up", () => onlyFrom(w.quiet, "2000 behind", { behind: 2000 }));
  await t.test("a trade in the last 30 minutes", async () => {
    await trade(8453, 29);
    await onlyFrom(w.active, "traded");
    await clear();
  });
  await t.test("an older trade, or another chain's", async () => {
    await trade(8453, 31);
    await trade(4663, 0);
    await onlyFrom(w.quiet, "old trade");
    await clear();
  });
  await t.test("a launch in the last 30 minutes", async () => {
    await sql`INSERT INTO bb_launches (chain_id, token, token_id, launcher, quote, pool_id, start_tick, lp_fee, supply, metadata_uri, name, symbol, block_number, block_time, tx_hash, log_index, tick, recipients)
              VALUES (8453, '0xa', 1, '0xb', '0xc', '0xd', 0, 0, 1, '', 'T', 'T', 1, now() - interval '29 minutes', '0x1', 0, 0, '[]'::jsonb)`;
    await onlyFrom(w.active, "launched");
    await clear();
  });
  await t.test("a claim leaves last_run_at to the run that finishes", async () => {
    await claimed(w.quiet + 1);
    assert.equal(await winners(), 1);
    const [r] = await sql`SELECT last_run_at < now() - interval '59 minutes' AS untouched FROM bb_launch_sync_cursor WHERE chain_id = 8453`;
    assert.equal(r.untouched, true);
  });
});
