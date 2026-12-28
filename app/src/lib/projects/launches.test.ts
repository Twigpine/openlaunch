import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { allLaunches } from "./launches.ts";

const row = (i: number) => ({ chain: "base", token: `0x${i}`, name: `T${i}`, symbol: "T" });
const serve = (total: number, failAt = Infinity) => {
  const all = Array.from({ length: total }, (_, i) => row(i));
  const asked: number[] = [];
  const get = async (url: string) => {
    const q = new URL(url, "http://x").searchParams;
    const offset = Number(q.get("offset")), limit = Number(q.get("limit"));
    asked.push(offset);
    if (offset >= failAt) return new Response("no", { status: 502 });
    return Response.json({ launches: all.slice(offset, offset + limit), has_more: offset + limit < total });
  };
  return { all, asked, get };
};

test("a wallet's every launch is offered, not only the newest page", async () => {
  const { all, get } = serve(450);
  assert.deepEqual(await allLaunches("0xa", undefined, get), { launches: all, next: null });
});

test("a failed page keeps what came before, and the next try goes on from it", async () => {
  const part = await allLaunches("0xa", undefined, serve(450, 200).get);
  assert.deepEqual([part.launches.length, part.next], [200, 1]);
  const { all, asked, get } = serve(450);
  assert.deepEqual(await allLaunches("0xa", part, get), { launches: all, next: null });
  assert.deepEqual(asked, [200, 400], "the first page is not read again");
});

test("a wallet past one reading's 10,000 is read to the end by going on", async () => {
  const { all, get } = serve(10_001);
  const first = await allLaunches("0xa", undefined, get);
  assert.deepEqual([first.launches.length, first.next], [10_000, 50]);
  const rest = await allLaunches("0xa", first, get);
  assert.deepEqual([rest.launches.length, rest.launches.at(-1), rest.next], [10_001, all.at(-1), null]);
});

test("a repeated token is kept once", async () => {
  let calls = 0;
  const same = async () => Response.json({ launches: [row(1)], has_more: ++calls < 3 });
  assert.deepEqual(await allLaunches("0xa", undefined, same), { launches: [row(1)], next: null });
  assert.equal(calls, 3);
});

test("a list that failed to load is told apart from a wallet with no launches", async () => {
  assert.deepEqual(await allLaunches("0xa", undefined, serve(0).get), { launches: [], next: null });
  assert.deepEqual(await allLaunches("0xa", undefined, serve(0, 0).get), { launches: [], next: 0 });
  assert.deepEqual(await allLaunches("0xa", undefined, async () => { throw new TypeError("offline"); }), { launches: [], next: 0 });
});

test("a wallet's launches have one fixed order, so no page skips one tied inside a block", () => {
  const queries = readFileSync(new URL("../launchpad/queries.ts", import.meta.url), "utf8");
  assert.match(queries, /l\.block_number DESC\$\{opts\.launcher \? db`, l\.token` : db``\}/);
});
