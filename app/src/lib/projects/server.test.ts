import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getMock, resetMock } from "../db-mock.ts";
import { clearMemo } from "../launchpad/memo.ts";
import { LIST_PAGE, REVIEW_PAGE, getProject, listForReview, listProjects, liveCategories, liveProjectPages, myProjects, projectAction, pruneProjectHits, recordProjectSeen, reviewProject } from "./server.ts";

/** Guards and decisions with the database mocked; the SQL itself was run against Postgres (docs/projects.md rules). */
const OWNER = "0x" + "1".repeat(40);
const ADMIN = "0x" + "2".repeat(40);
const KEY = `t/${"a".repeat(48)}.webp`;
const FIELDS = { name: "Paper Boat", tagline: "Send files", description: "For teams", category: "apps", website: "https://paperboat.app/", repo: "", x_handle: "", token: "", logo_key: KEY, banner_key: "" };
const ROW = { id: 7, slug: "paper-boat", owner: OWNER, ...FIELDS, repo: null, x_handle: null, banner_key: null, token_chain: null, token: null, status: "live", reason: null, proposed: null, featured: false, rev: 3, created_at: "", updated_at: "", listed_at: "" };
let n = 0;
const signed = (wallet: string, over: Record<string, unknown> = {}) => ({ wallet, nonce: (++n).toString(16).padStart(32, "0"), ts: Date.now(), signature: "0x12", ...over });

type World = { verified: boolean; launched: boolean; own: number; slugs: string[]; row: Record<string, unknown> | null };
let world: World;
let writes: { sql: string; values: unknown[] }[];

beforeEach(() => {
  resetMock();
  clearMemo();
  process.env.PROJECTS = "on";
  process.env.ADMIN_WALLETS = ADMIN;
  world = { verified: true, launched: true, own: 0, slugs: [], row: { ...ROW } };
  writes = [];
  getMock().query = async (sql, values) => {
    if (/^\s*(INSERT INTO|UPDATE) bb_projects/.test(sql)) {
      writes.push({ sql, values });
      return [{ id: 7 }];
    }
    if (sql.includes("FROM bb_profiles")) return world.verified ? [{}] : [];
    if (sql.includes("FROM bb_launches")) return world.launched ? [{}] : [];
    if (sql.includes("count(*)::int AS n FROM bb_projects")) return [{ n: world.own }];
    if (sql.includes("SELECT slug FROM bb_projects")) return world.slugs.map((slug) => ({ slug }));
    if (sql.includes("SELECT * FROM bb_projects")) return world.row ? [world.row] : [];
    return [];
  };
});
afterEach(() => {
  delete process.env.PROJECTS;
  delete process.env.ADMIN_WALLETS;
  resetMock();
});
const refused = (r: { ok: boolean; status?: unknown }, status: number) => assert.deepEqual([r.ok, r.status], [false, status]);

test("submit: waits for review, under a free slug", async () => {
  world.slugs = ["paper-boat", "paper-boat-2"];
  assert.deepEqual(await projectAction(signed(OWNER, { action: "submit", ...FIELDS })), { ok: true, slug: "paper-boat-3", status: "pending", review: true });
  assert.equal(writes.length, 1);
  assert.doesNotMatch(writes[0].sql, /status|featured|listed_at/, "a builder never sets these");
});

test("submit refusals write nothing", async () => {
  const submit = () => projectAction(signed(OWNER, { action: "submit", ...FIELDS, token: `base:${"0x" + "3".repeat(40)}` }));
  world.verified = false;
  refused(await submit(), 403);
  world.verified = true;
  world.launched = false;
  refused(await submit(), 400);
  world.launched = true;
  world.own = 5;
  refused(await submit(), 429);
  world.own = 0;
  getMock().verifyResult = false;
  refused(await submit(), 401);
  process.env.PROJECTS = "off";
  refused(await submit(), 503);
  refused(await projectAction(signed(OWNER, { action: "submit", ...FIELDS, ts: Date.now() - 600_000 })), 503);
  process.env.PROJECTS = "invite";
  refused(await projectAction(signed(OWNER, { action: "submit", ...FIELDS, ts: Date.now() - 600_000 })), 400);
  assert.equal(writes.length, 0);
});

test("a live project's new link waits for review and leaves the page's own link alone", async () => {
  const r = await projectAction(signed(OWNER, { action: "edit", slug: "paper-boat", ...FIELDS, website: "https://elsewhere.app/" }));
  assert.deepEqual(r, { ok: true, slug: "paper-boat", status: "live", review: true });
  assert.doesNotMatch(writes[0].sql, /\b(website|name|repo|x_handle|token) = /);
  assert.ok(writes[0].values.some((v) => (v as { website?: string } | null)?.website === "https://elsewhere.app/"));
});

test("a live project's text changes at once; a rejected one goes back to review; a hidden one is closed", async () => {
  const edit = () => projectAction(signed(OWNER, { action: "edit", slug: "paper-boat", ...FIELDS, tagline: "New words" }));
  assert.deepEqual(await edit(), { ok: true, slug: "paper-boat", status: "live", review: false });
  world.row = { ...ROW, status: "rejected" };
  assert.deepEqual(await edit(), { ok: true, slug: "paper-boat", status: "pending", review: true });
  writes = [];
  world.row = { ...ROW, status: "hidden" };
  refused(await edit(), 403);
  world.row = null;
  refused(await edit(), 404);
  assert.equal(writes.length, 0);
});

test("review: only an admin, only the version they read, with a reason to turn one down", async () => {
  const review = (over: Record<string, unknown>, wallet = ADMIN) => reviewProject(signed(wallet, { slug: "paper-boat", rev: 3, reason: "", ...over }));
  world.row = { ...ROW, status: "pending" };
  refused(await review({ decision: "approve" }, OWNER), 403);
  refused(await review({ decision: "approve", rev: 2 }), 409);
  refused(await review({ decision: "reject" }), 400);
  refused(await review({ decision: "feature" }), 409);
  assert.equal(writes.length, 0);
  assert.deepEqual(await review({ decision: "approve" }), { ok: true, status: "live" });
  assert.deepEqual(await review({ decision: "reject", reason: "Not theirs" }), { ok: true, status: "rejected" });
});

test("review of a live project's change: approve applies it, reject keeps the page live", async () => {
  const proposed = { name: "Paper Ship", website: "https://ship.app/", repo: "", x_handle: "", token: "" };
  const review = (decision: string, reason = "") => reviewProject(signed(ADMIN, { slug: "paper-boat", rev: 3, decision, reason }));
  const wrote = (i: number, value: string) => writes[i].values.some((v) => v === value);
  refused(await review("approve"), 409);
  world.row = { ...ROW, proposed };
  assert.deepEqual(await review("reject", "Wrong site"), { ok: true, status: "live" });
  assert.ok(!wrote(0, proposed.website));
  assert.deepEqual(await review("approve"), { ok: true, status: "live" });
  assert.ok(wrote(1, proposed.website) && wrote(1, proposed.name));
});

test("nothing is public, and nothing counts, until the switch is on", async () => {
  let asked = 0;
  getMock().query = async () => (asked++, [{ ...ROW }]);
  for (const mode of ["off", "invite"]) {
    process.env.PROJECTS = mode;
    assert.deepEqual(await listProjects(), { projects: [], hasMore: false });
    assert.deepEqual([await liveCategories(), await liveProjectPages()], [[], []]);
    assert.equal(await getProject("paper-boat"), null);
    assert.equal(await recordProjectSeen({ kind: "view", slug: "paper-boat" }, "h"), false);
  }
  assert.equal(asked, 0);
});

test("a public project carries no review state; the owner's list needs a signature", async () => {
  getMock().query = async (sql) => (sql.includes("WHERE p.") ? [{ ...ROW, reason: "x", proposed: { name: "y" } }] : []);
  const { projects: [p] } = await listProjects();
  for (const k of ["reason", "proposed", "rev", "status", "clicks_30d"]) assert.ok(!(k in p), k);
  getMock().verifyResult = false;
  refused(await myProjects(signed(OWNER)), 401);
});

test("the admin queue is paged, so every project can be reached", async () => {
  let rows = REVIEW_PAGE + 1;
  getMock().query = async (sql) => (sql.includes("OFFSET") ? Array.from({ length: rows }, (_, id) => ({ ...ROW, id })) : []);
  const first = await listForReview();
  assert.deepEqual([first.projects.length, first.hasMore], [REVIEW_PAGE, true]);
  rows = 3;
  const last = await listForReview(REVIEW_PAGE);
  assert.deepEqual([last.projects.length, last.hasMore], [3, false]);
});

test("the directory is paged, and each category's pages are its own", async () => {
  const asked: unknown[][] = [];
  getMock().query = async (sql, values) => (sql.includes("OFFSET") ? (asked.push(values), Array.from({ length: values.includes("games") ? 2 : LIST_PAGE + 1 }, (_, id) => ({ ...ROW, id }))) : []);
  const all = await listProjects({ offset: LIST_PAGE });
  assert.deepEqual([all.projects.length, all.hasMore], [LIST_PAGE, true]);
  const games = await listProjects({ category: "games", offset: LIST_PAGE });
  assert.deepEqual([games.projects.length, games.hasMore], [2, false], "never the other list's cached page");
  assert.ok(asked.every((v) => v.at(-1) === LIST_PAGE));
});

test("old visitor rows go hourly, with the directory off too, and a failure is tried again", async () => {
  delete process.env.PROJECTS;
  let deletes = 0, broken = true;
  getMock().query = async (sql) => {
    if (sql.includes("DELETE FROM bb_project_hits") && (deletes++, broken)) throw new Error("db down");
    return [];
  };
  const t = Date.now();
  await assert.rejects(pruneProjectHits(t));
  broken = false;
  await pruneProjectHits(t + 15_000);
  assert.equal(deletes, 2);
  await pruneProjectHits(t + 60_000);
  assert.equal(deletes, 2, "once an hour");
  await pruneProjectHits(t + 3_700_000);
  assert.equal(deletes, 3);
  assert.match(readFileSync(new URL("../launchpad/loop.ts", import.meta.url), "utf8"), /void pruneProjectHits\(\)/);
});

test("a visitor's hash is mixed with the project, so two projects' visitors never link", async () => {
  const seen: unknown[][] = [];
  getMock().query = async (sql, values) => (sql.includes("bb_project_hits (") ? (seen.push(values), [{}]) : []);
  await recordProjectSeen({ kind: "view", slug: "a" }, "same");
  await recordProjectSeen({ kind: "view", slug: "b" }, "same");
  assert.notEqual(seen[0][1], seen[1][1]);
  assert.ok(!seen.flat().includes("same"));
});
