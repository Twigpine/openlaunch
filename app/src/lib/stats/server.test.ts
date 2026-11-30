import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { getMock, resetMock } from "@/lib/db-mock";
import { SYNCED_FOREVER } from "@/lib/launchpad/holders";
import { getProtocolStats } from "./server.ts";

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
