import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { getMock, resetMock } from "../db-mock.ts";
import { CHAIN_IDS, CHAIN_KEYS, type ChainKey } from "../chainKeys.ts";
import { SYNC_ACTIVE_WINDOW_S, SYNC_BEHIND_BLOCKS, syncWaits } from "./syncSchedule.ts";

// The real pollAll, claimChain, applyRange and loop, on the mock database and chain. claimChain.db.test.ts runs the claim's SQL itself.
const FACTORY = "0x1111111111111111111111111111111111111111";
const LOCKER = "0x2222222222222222222222222222222222222222";
const TOKEN = "0x3333333333333333333333333333333333333333";
const WALLET = "0x4444444444444444444444444444444444444444";
const ZERO = "0x0000000000000000000000000000000000000000";
const POOL = `0x${"5".repeat(64)}`;
const HEAD = 1100n;
for (const suffix of ["", "_ROBINHOOD", "_ARC", "_ELYSIUM"]) {
  process.env[`NEXT_PUBLIC_LAUNCH_FACTORY${suffix}`] = FACTORY;
  process.env[`NEXT_PUBLIC_LAUNCH_LOCKER${suffix}`] = LOCKER;
  process.env[`LAUNCH_DEPLOY_BLOCK${suffix}`] = "1000";
}
// imported once the addresses above are set: the configured chains are read when config.ts loads
let NOT_DUE: string;
let claimChain: typeof import("./indexer.ts").claimChain;
let pollAll: typeof import("./indexer.ts").pollAll;
let startLaunchSyncLoop: typeof import("./loop.ts").startLaunchSyncLoop;
before(async () => {
  ({ NOT_DUE, claimChain, pollAll } = await import("./indexer.ts"));
  ({ startLaunchSyncLoop } = await import("./loop.ts"));
});
after(resetMock);

type Filter = { address: string | string[]; events?: { name: string }[]; event?: { name: string }; fromBlock: bigint; toBlock: bigint };
const chainOf = (cid: unknown) => CHAIN_KEYS.find((k) => CHAIN_IDS[k] === cid)!;
const realFetch = globalThis.fetch;
const realWarn = console.warn;

let due: (chain: ChainKey) => boolean;
let claimError: ((chain: ChainKey) => Error | null) | null;
let claims: { chain: ChainKey; values: unknown[] }[];
let queries: { sql: string; values: unknown[] }[];
let headReads: number;
let filters: Filter[];
let logs: (f: Filter) => unknown[];
let headGate: Promise<void> | null;
let warnings: string[];
let launches: { token: string; pool_id: string; token_id: bigint; quote: string }[];

beforeEach(() => {
  resetMock();
  due = () => true;
  claimError = null;
  claims = [];
  queries = [];
  headReads = 0;
  filters = [];
  logs = () => [];
  headGate = null;
  warnings = [];
  launches = [];
  console.warn = (...a: unknown[]) => void warnings.push(a.join(" "));
  globalThis.fetch = async () => { throw new Error("no network in tests"); };
  const m = getMock();
  m.query = async (sql, values) => {
    queries.push({ sql, values });
    if (sql.includes("SET claimed_at = now()")) {
      const chain = chainOf(values[0]);
      claims.push({ chain, values });
      const err = claimError?.(chain);
      if (err) throw err;
      return due(chain) ? [{ chain_id: values[0] }] : [];
    }
    if (sql.includes("SELECT cursor_block FROM bb_launch_sync_cursor")) return [{ cursor_block: 1050n }];
    if (sql.includes("INSERT INTO bb_launches")) {
      launches.push({ token: String(values[1]), token_id: values[2] as bigint, quote: String(values[4]), pool_id: String(values[5]) });
      return [{ token: values[1] }];
    }
    if (sql.includes("SELECT token, pool_id, token_id, quote FROM bb_launches")) return launches;
    if (sql.includes("INSERT INTO bb_launch_fee_events")) return [{ tx_hash: values[1], usd: null }];
    return [];
  };
  m.publicClient = {
    getBlockNumber: async () => { headReads++; await headGate; return HEAD; },
    getBlock: async () => ({ timestamp: 1_766_000_000n }),
    readContract: async ({ functionName }: { functionName: string }) => (functionName === "recipientsOf" ? [] : "Test"),
    getLogs: async (f: Filter) => { filters.push(f); return logs(f); },
  };
});
afterEach(() => {
  console.warn = realWarn;
  globalThis.fetch = realFetch;
});

/** pollAll with only Base due, so one chain's reads can be looked at alone. */
const onlyBase = () => { due = (c) => c === "base"; };
const log = (address: string, eventName: string, args: object, logIndex: number, blockNumber = 1060n) =>
  ({ address, eventName, args, logIndex, blockNumber, transactionHash: `0x${logIndex.toString(16).padStart(64, "0")}` });
const launched = log(FACTORY, "Launched", { token: TOKEN, tokenId: 7n, launcher: WALLET, quote: ZERO, poolId: POOL, startTick: 0, lpFee: 0, supply: 1n, metadataURI: "" }, 1);
const paid = log(LOCKER, "Paid", { tokenId: 7n, account: WALLET, currency: ZERO, amount: 5n }, 2);
const padFilters = () => filters.filter((f) => f.events);
const addresses = (f: Filter) => [f.address].flat().map((a) => a.toLowerCase());

test("a chain that is not due is skipped with no chain read and no heal", async () => {
  due = () => false;
  const out = await pollAll();
  for (const c of CHAIN_KEYS) assert.deepEqual(out[c], { status: "skipped", reason: NOT_DUE });
  assert.equal(headReads + filters.length, 0);
  assert.equal(queries.length, CHAIN_KEYS.length * 2, "the cursor row and the claim, nothing else");
});

test("only the chains that are due are scanned", async () => {
  due = (c) => c === "arc";
  const out = await pollAll();
  assert.equal(out.arc.status, "synced");
  assert.equal(headReads, 1);
  for (const c of ["base", "robinhood", "elysium"]) assert.equal(out[c].reason, NOT_DUE);
});

test("each chain is claimed with its own waits", async () => {
  due = () => false;
  await pollAll();
  assert.deepEqual(claims.map((c) => c.chain).sort(), [...CHAIN_KEYS].sort());
  for (const { chain, values } of claims) {
    const w = syncWaits(chain), id = CHAIN_IDS[chain];
    assert.deepEqual(values, [id, SYNC_BEHIND_BLOCKS, w.catchUp, id, SYNC_ACTIVE_WINDOW_S, id, SYNC_ACTIVE_WINDOW_S, w.active, w.quiet], chain);
  }
});

test("a claim the database refuses is reported as a failure without its URL, and the other chains still run", async () => {
  claimError = (c) => (c === "base" ? new Error("read failed at https://db.example/secret-key") : null);
  const out = await pollAll();
  assert.deepEqual(out.base, { status: "skipped", reason: "read failed at <url>" });
  for (const c of ["robinhood", "arc", "elysium"]) assert.equal(out[c].status, "synced", c);
  assert.ok(warnings.some((w) => w.includes("claim base")));
  assert.ok(!warnings.some((w) => w.includes("secret-key")));
});

test("a scan still running is joined without a second claim, and the next one claims again", async () => {
  onlyBase();
  let open!: () => void;
  headGate = new Promise((r) => (open = r));
  const baseClaims = () => claims.filter((c) => c.chain === "base").length;
  const first = pollAll();
  while (headReads === 0) await new Promise((r) => setImmediate(r));
  const second = pollAll();
  open();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.base.status, "synced");
  assert.equal(b.base, a.base, "the running scan's own result");
  assert.equal(baseClaims(), 1);
  assert.equal(headReads, 1);
  await pollAll();
  assert.equal(baseClaims(), 2);
  assert.equal(headReads, 2);
});

test("a chain that cannot run says why instead of not due, and claims nothing", async () => {
  onlyBase();
  delete process.env.LAUNCH_DEPLOY_BLOCK;
  try {
    assert.equal(await claimChain("base"), true);
    assert.deepEqual((await pollAll()).base, { status: "skipped", reason: "deploy_block_unset" });
    assert.ok(!claims.some((c) => c.chain === "base"));
  } finally {
    process.env.LAUNCH_DEPLOY_BLOCK = "1000";
  }
});

test("one call reads the factory's and the locker's events, and each log is applied by its own address", async () => {
  onlyBase();
  const elsewhere = [log(LOCKER, "Launched", launched.args, 3), log(FACTORY, "Paid", paid.args, 4)];
  logs = (f) => (f.events ? [paid, ...elsewhere, launched] : []);
  const { base } = await pollAll();
  assert.equal(padFilters().length, 1);
  assert.deepEqual(addresses(padFilters()[0]).sort(), [FACTORY, LOCKER]);
  assert.deepEqual(padFilters()[0].events!.map((e) => e.name).sort(), ["Burned", "Claimed", "Collected", "Credited", "Launched", "Paid"]);
  assert.equal(base.launches, 1, "a Launched from another address is not a launch");
  assert.deepEqual(launches.map((l) => l.token), [TOKEN]);
  const fees = queries.filter((q) => q.sql.includes("INSERT INTO bb_launch_fee_events"));
  assert.ok(fees.some((q) => q.sql.includes("'paid'") && q.values[2] === 2), "the fee of a launch from the same range is recorded");
  assert.ok(!fees.some((q) => q.values[2] === 4), "a locker event from the factory's address is not a fee");
});

test("one block over the node's cap is read with the two separate calls, and nothing is lost", async () => {
  onlyBase();
  logs = (f) => {
    if (!f.events || f.fromBlock > 1060n || f.toBlock < 1060n) return [];
    const from = addresses(f);
    if (from.length > 1) throw new Error("query exceeds max results 2000");
    return from[0] === FACTORY ? [launched] : [paid];
  };
  const { base } = await pollAll();
  const apart = padFilters().filter((f) => addresses(f).length === 1);
  assert.deepEqual(apart.map((f) => [addresses(f)[0], f.fromBlock, f.toBlock]), [[FACTORY, 1060n, 1060n], [LOCKER, 1060n, 1060n]]);
  assert.deepEqual([base.launches, base.fees, base.caught_up], [1, 1, true]);
});

test("the loop says nothing about a chain that is not due, and warns about one that fails", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const g = globalThis as typeof globalThis & { __launchSyncLoop?: NodeJS.Timeout };
  const settle = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)); };
  const skipped = () => warnings.filter((w) => w.includes("] skipped:"));
  t.mock.method(console, "log", () => {});
  process.env.LAUNCH_SYNC_INTERVAL_MS = "30000";
  due = () => false;
  try {
    assert.equal(startLaunchSyncLoop(), true);
    assert.equal(startLaunchSyncLoop(), false, "one loop per process");
    t.mock.timers.tick(3_000);
    await settle();
    assert.equal(claims.length, CHAIN_KEYS.length, "the first tick asks for every chain");
    assert.deepEqual(skipped(), []);
    claimError = (c) => (c === "arc" ? new Error("database is down") : null);
    t.mock.timers.tick(27_000);
    await settle();
    assert.equal(claims.length, CHAIN_KEYS.length * 2);
    assert.deepEqual(skipped(), ["[launch-sync:arc] skipped: database is down"]);
  } finally {
    clearInterval(g.__launchSyncLoop);
    delete g.__launchSyncLoop;
    delete process.env.LAUNCH_SYNC_INTERVAL_MS;
  }
});
