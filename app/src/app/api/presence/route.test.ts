import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { getMock, resetMock } from "@/lib/db-mock";
import { clearMemo } from "@/lib/launchpad/memo";
import { GET, POST } from "./route.ts";

const request = (ua: string, ip: string) =>
  new Request("http://localhost/api/presence", { method: "POST", headers: { "user-agent": ua, "fly-client-ip": ip } });

beforeEach(() => {
  resetMock();
  clearMemo(); // the pulse memo caches a failure just as it caches a success
});

test("GET turns a pulse database outage into JSON 502 with no-store", async () => {
  getMock().presenceShouldThrow = true;
  const res = await GET();
  assert.equal(res.status, 502);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), { error: "could not load presence" });
});

test("POST turns both the bot-pulse read failure and the beacon write failure into JSON 502", async () => {
  getMock().presenceShouldThrow = true;
  const bot = await POST(request("curl/8.0", "1.2.3.4"));
  assert.equal(bot.status, 502);
  assert.equal(bot.headers.get("cache-control"), "no-store");
  assert.deepEqual(await bot.json(), { error: "could not load presence" });

  const browser = await POST(request("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "5.6.7.8"));
  assert.equal(browser.status, 502);
  assert.equal(browser.headers.get("cache-control"), "no-store");
  assert.deepEqual(await browser.json(), { error: "could not record presence" });
});

test("an available database still returns the pulse for GET and POST", async () => {
  const get = await GET();
  assert.equal(get.status, 200);
  assert.equal(get.headers.get("cache-control"), "no-store");
  assert.deepEqual(await get.json(), { visits: 0, online: 0 });

  const post = await POST(request("Mozilla/5.0 (X11; Linux x86_64)", "9.8.7.6"));
  assert.equal(post.status, 200);
  assert.deepEqual(await post.json(), { visits: 0, online: 0 });
});
