import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { allLaunches } from "./launches.ts";

const row = (i: number) => ({ chain: "base", token: `0x${i}`, name: `T${i}`, symbol: "T" });
const all = Array.from({ length: 450 }, (_, i) => row(i));
const serve = (failAt = Infinity) => async (url: string) => {
  const q = new URL(url, "http://x").searchParams;
  const offset = Number(q.get("offset")), limit = Number(q.get("limit"));
  if (offset >= failAt) return new Response("no", { status: 502 });
  return Response.json({ launches: all.slice(offset, offset + limit), has_more: offset + limit < all.length });
};

test("a wallet's every launch is offered, not only the newest page", async () => {
  assert.deepEqual(await allLaunches("0xa", serve()), { launches: all, complete: true });
});

test("a failed page keeps what came before; a repeated token is kept once", async () => {
  const part = await allLaunches("0xa", serve(200));
  assert.deepEqual([part.launches.length, part.complete], [200, false]);
  let calls = 0;
  const same = async () => Response.json({ launches: [row(1)], has_more: ++calls < 3 });
  assert.deepEqual(await allLaunches("0xa", same), { launches: [row(1)], complete: true });
  assert.equal(calls, 3);
});

test("a list that failed to load is told apart from a wallet with no launches", async () => {
  assert.deepEqual(await allLaunches("0xa", async () => Response.json({ launches: [], has_more: false })), { launches: [], complete: true });
  assert.deepEqual(await allLaunches("0xa", serve(0)), { launches: [], complete: false });
  assert.deepEqual(await allLaunches("0xa", async () => { throw new TypeError("offline"); }), { launches: [], complete: false });
});

test("a wallet's launches have one fixed order, so no page skips one tied inside a block", () => {
  const queries = readFileSync(new URL("../launchpad/queries.ts", import.meta.url), "utf8");
  assert.match(queries, /l\.block_number DESC\$\{opts\.launcher \? db`, l\.token` : db``\}/);
});
