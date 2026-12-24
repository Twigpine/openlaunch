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
  assert.deepEqual(await allLaunches("0xa", serve()), all);
});

test("a failed page keeps what came before; a repeated token is kept once", async () => {
  assert.equal((await allLaunches("0xa", serve(200))).length, 200);
  let calls = 0;
  const same = async () => Response.json({ launches: [row(1)], has_more: ++calls < 3 });
  assert.deepEqual(await allLaunches("0xa", same), [row(1)]);
  assert.equal(calls, 3);
});

test("a wallet's launches have one fixed order, so no page skips one tied inside a block", () => {
  const queries = readFileSync(new URL("../launchpad/queries.ts", import.meta.url), "utf8");
  assert.match(queries, /l\.block_number DESC\$\{opts\.launcher \? db`, l\.token` : db``\}/);
});
