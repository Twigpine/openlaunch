import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { getMock, resetMock } from "@/lib/db-mock";
import { SYNCED_FOREVER } from "@/lib/launchpad/holders";
import { clearMemo } from "@/lib/launchpad/memo";
import { getProtocolStats, getProtocolStatsCached } from "./server.ts";

const TOKEN = `0x${"ab".repeat(20)}`;
const row = (name: string, holders: number, holders_synced_block: bigint | null) => ({
  chain_id: 8453,
  token: TOKEN,
  name,
  symbol: name.toUpperCase(),
  trades: 3,
  volume_usd: 100,
  holders,
  holders_synced_block,
  block_time: "2026-11-01T00:00:00.000Z",
});

beforeEach(() => resetMock());

test("top launches report holders only after the transfer backfill completes, in both windows", async () => {
  getMock().statsTopRows = [row("synced", 0, SYNCED_FOREVER), row("indexing", 3, 1_000_101n), row("unstarted", 9, null)];
  for (const window of ["7d", "all"] as const) {
    const stats = await getProtocolStats({ window, now: Date.parse("2026-11-13T12:00:00.000Z") });
    assert.deepEqual(
      stats.top.map((t) => t.holders),
      [0, null, null],
      `${window}: a partial backfill is not a count of zero`,
    );
  }
});

test("a good read is reused, a failed one is not, and reads never overlap", async () => {
  clearMemo();
  getMock().dbUnavailable = true;
  assert.equal((await getProtocolStatsCached("7d", null)).available, false);
  getMock().dbUnavailable = false;

  let transactions = 0;
  let open = 0;
  let most = 0;
  getMock().query = async (sql: string) => {
    if (sql.includes("GROUPING SETS") && sql.includes("FROM bb_launches\n")) {
      transactions += 1;
      most = Math.max(most, ++open);
      await new Promise((r) => setTimeout(r, 5));
      open -= 1;
    }
    return [];
  };
  const [a, b] = await Promise.all([getProtocolStatsCached("7d", null), getProtocolStatsCached("7d", null)]);
  assert.equal(a.available, true, "the outage was not remembered");
  assert.equal(a, b);
  assert.equal(transactions, 1, "one read answers both");
  await Promise.all((["7d", "30d", "90d", "all"] as const).flatMap((w) => (["base", "arc"] as const).map((c) => getProtocolStatsCached(w, c))));
  assert.equal(transactions, 9);
  assert.equal(most, 1, "one database snapshot at a time");
});
