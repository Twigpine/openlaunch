import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { ADMIN_COOKIE } from "@/lib/admin/session";
import { getMock, resetMock } from "@/lib/db-mock";
import { GET } from "./route.ts";

const ADMIN = `0x${"a".repeat(40)}`;
const authed = () =>
  new Request("http://localhost/api/posts/reported", { headers: { cookie: `${ADMIN_COOKIE}=${"B".repeat(43)}` } });

beforeEach(() => {
  resetMock();
  process.env.ADMIN_WALLETS = ADMIN;
});

test("the reported queue turns a database outage into JSON 502 with the private no-store policy intact", async () => {
  getMock().adminSessionValid = true;
  getMock().reportedShouldThrow = true;
  const res = await GET(authed());
  assert.equal(res.status, 502);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await res.json(), { error: "could not load reported posts" });
});

test("the admin session gate still runs before the queue read", async () => {
  getMock().adminSessionValid = false;
  getMock().reportedShouldThrow = true;
  const res = await GET(new Request("http://localhost/api/posts/reported"));
  assert.equal(res.status, 401);
  assert.match(String((await res.json() as { error: string }).error), /admin session/);
});

test("an available database still serves the queue to the signed-in admin", async () => {
  getMock().adminSessionValid = true;
  const res = await GET(authed());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await res.json(), { posts: [] });
});
