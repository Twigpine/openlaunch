import assert from "node:assert/strict";
import { test } from "node:test";
import { getMock, resetMock } from "../db-mock.ts";
import { pairsTick } from "./pairsServer.ts";

test("pair prices are sampled once per clock minute, also when a tick comes just under a minute later", async (t) => {
  resetMock();
  t.after(resetMock);
  const at = "2026-12-01T00:00:00.000Z", address = `0x${"a".repeat(40)}`;
  // suspended: still sampled, but the list does not read its price
  const pair = { chain_id: 8453, address, symbol: "PAIR", name: "Pair", decimals: 18, status: "suspended", status_by: "admin", status_at: at, listed_at: at, price_kind: "univ4", price_pool: `0x${"b".repeat(64)}`, price_quote: `0x${"0".repeat(40)}`, price_hook: null };
  getMock().query = async (sql) => (sql.includes("SELECT * FROM bb_pairs") ? [pair] : []);
  let reads = 0;
  const read = async () => { reads++; throw new Error("no chain in tests"); };
  getMock().publicClient = { readContract: read, multicall: read, getBlock: read, getBlockNumber: read };
  t.mock.method(console, "warn", () => {});
  const minute = Date.UTC(2026, 11, 22, 3, 0);
  const sampled = async (now: number) => { const before = reads; await pairsTick(now); return reads > before; };
  assert.equal(await sampled(minute + 500), true);
  assert.equal(await sampled(minute + 30_000), false, "the same minute");
  assert.equal(await sampled(minute + 60_100), true, "59.6 s later, in the next minute");
  assert.equal(await sampled(minute + 119_900), false);
  assert.equal(await sampled(minute + 120_000), true);
});
