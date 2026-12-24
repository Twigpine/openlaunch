import "server-only";
import { createHash } from "node:crypto";
import { isAddress } from "viem";
import { chainIdOf, chainKeyOf } from "@/lib/chainPublic";
import { maybeDb, type Db } from "@/lib/db";
import { forgetMemoPrefix, memo } from "@/lib/launchpad/memo";
import { tsFresh } from "@/lib/launchpad/posts";
import { adminWallets, consumeNonce, isNonce, verify } from "@/lib/launchpad/postsServer";
import {
  PROJECTS_PER_WALLET,
  PROJECT_REASON_MAX,
  buildMyProjectsMessage,
  buildProjectMessage,
  buildProjectReviewMessage,
  hitSlot,
  identityOf,
  isProjectAction,
  isProjectCategory,
  isProjectDecision,
  isSlug,
  readProjectFields,
  sameIdentity,
  slugOf,
  tokenParts,
  type ProjectCategory,
  type ProjectFields,
  type ProjectIdentity,
  type ProjectSeen,
  type ProjectStatus,
} from "./projects";
import { projectsMode } from "./switch";

/**
 * Server half of the project directory (projects.ts holds the rules). Every write is a wallet signature over exactly
 * what is stored, checked on Base; every admin decision also needs the admin session (the route's gate).
 */
type Fail = { ok: false; error: string; status: number };
const fail = (error: string, status: number): Fail => ({ ok: false, error, status });

type Row = {
  id: bigint | number; slug: string; owner: string; name: string; tagline: string; description: string; category: string;
  website: string; repo: string | null; x_handle: string | null; logo_key: string; banner_key: string | null;
  token_chain: number | null; token: string | null; status: ProjectStatus; reason: string | null; proposed: ProjectIdentity | null;
  featured: boolean; rev: number; created_at: string; updated_at: string; listed_at: string | null;
  views?: number; clicks?: number; clicks_30d?: number;
};

export type ProjectPublic = ProjectFields & { slug: string; owner: string; featured: boolean; listed_at: string | null; updated_at: string; views: number; clicks: number };
/** What the owner and the admins see as well. */
export type ProjectPrivate = ProjectPublic & { status: ProjectStatus; reason: string | null; proposed: ProjectIdentity | null; rev: number; created_at: string; clicks_30d: number };

function fieldsOf(r: Row): ProjectFields {
  const chain = r.token_chain === null ? null : chainKeyOf(r.token_chain);
  return {
    name: r.name, tagline: r.tagline, description: r.description, category: isProjectCategory(r.category) ? r.category : "other",
    website: r.website, repo: r.repo ?? "", x_handle: r.x_handle ?? "", token: chain && r.token ? `${chain}:${r.token}` : "",
    logo_key: r.logo_key, banner_key: r.banner_key ?? "",
  };
}
function publicOf(r: Row): ProjectPublic {
  return { ...fieldsOf(r), slug: r.slug, owner: r.owner, featured: r.featured, listed_at: r.listed_at, updated_at: r.updated_at, views: r.views ?? 0, clicks: r.clicks ?? 0 };
}
function privateOf(r: Row): ProjectPrivate {
  return { ...publicOf(r), status: r.status, reason: r.reason, proposed: r.proposed, rev: r.rev, created_at: r.created_at, clicks_30d: r.clicks_30d ?? 0 };
}

/** Every project with its all-time counts and its clicks of the last 30 days. */
const withCounts = (db: Db) => db`
  SELECT p.*, COALESCE(c.views, 0)::int AS views, COALESCE(c.clicks, 0)::int AS clicks, COALESCE(c.clicks_30d, 0)::int AS clicks_30d
    FROM bb_projects p
    LEFT JOIN LATERAL (SELECT sum(d.views) AS views, sum(d.clicks) AS clicks, sum(d.clicks) FILTER (WHERE d.day > (now() AT TIME ZONE 'UTC')::date - 30) AS clicks_30d
                         FROM bb_project_daily d WHERE d.project_id = p.id) c ON true`;

/* ─────────────────────────────── reading ─────────────────────────────── */

const MEMO = "projects:";
const READ_TTL_MS = 10_000;
/** After a write: this machine reads fresh at once, another within READ_TTL_MS. */
function forgetProjects(): void {
  forgetMemoPrefix(MEMO);
}

export const LIST_PAGE = 60;
/** A page of the live projects: featured ones first, then newest. Views and clicks never decide the order. */
export async function listProjects({ category = null, offset = 0 }: { category?: ProjectCategory | null; offset?: number } = {}): Promise<{ projects: ProjectPublic[]; hasMore: boolean }> {
  if (projectsMode() !== "on") return { projects: [], hasMore: false };
  return memo(`${MEMO}list:${category ?? ""}:${offset}`, READ_TTL_MS, async () => {
    const db = maybeDb();
    if (!db) return { projects: [], hasMore: false };
    const rows = await db<Row[]>`
      ${withCounts(db)} WHERE p.status = 'live' AND (${category}::text IS NULL OR p.category = ${category})
       ORDER BY p.featured DESC, p.listed_at DESC NULLS LAST, p.id DESC LIMIT ${LIST_PAGE + 1} OFFSET ${offset}`;
    return { projects: rows.slice(0, LIST_PAGE).map(publicOf), hasMore: rows.length > LIST_PAGE };
  });
}

/** The categories with a live project in them. */
export async function liveCategories(): Promise<string[]> {
  if (projectsMode() !== "on") return [];
  return memo(`${MEMO}categories`, READ_TTL_MS, async () => {
    const db = maybeDb();
    if (!db) return [];
    return (await db<{ category: string }[]>`SELECT DISTINCT category FROM bb_projects WHERE status = 'live'`).map((r) => r.category);
  });
}

/** Every live project's address, for the sitemap (one file holds 50,000 at most, tokens and pages included). */
export async function liveProjectPages(): Promise<{ slug: string; updated_at: string }[]> {
  const db = maybeDb();
  if (projectsMode() !== "on" || !db) return [];
  return db<{ slug: string; updated_at: string }[]>`SELECT slug, updated_at FROM bb_projects WHERE status = 'live' ORDER BY listed_at DESC NULLS LAST, id DESC LIMIT 40000`;
}

/** One live project; null for any other, whatever the reason. */
export async function getProject(slug: string): Promise<ProjectPublic | null> {
  if (projectsMode() !== "on" || !isSlug(slug)) return null;
  const db = maybeDb();
  if (!db) return null;
  const [r] = await db<Row[]>`${withCounts(db)} WHERE p.slug = ${slug} AND p.status = 'live'`;
  return r ? publicOf(r) : null;
}

export const REVIEW_PAGE = 50;
/** A page of the admin queue: what waits for a decision first (oldest first), then the rest, latest change first. */
export async function listForReview(offset = 0): Promise<{ projects: ProjectPrivate[]; hasMore: boolean }> {
  const db = maybeDb();
  if (!db) return { projects: [], hasMore: false };
  const rows = await db<Row[]>`
    ${withCounts(db)} WHERE p.status <> 'removed'
     ORDER BY (p.status = 'pending' OR (p.status = 'live' AND p.proposed IS NOT NULL)) DESC,
              CASE WHEN p.status = 'pending' OR (p.status = 'live' AND p.proposed IS NOT NULL) THEN p.updated_at END ASC,
              p.updated_at DESC, p.id DESC LIMIT ${REVIEW_PAGE + 1} OFFSET ${offset}`;
  return { projects: rows.slice(0, REVIEW_PAGE).map(privateOf), hasMore: rows.length > REVIEW_PAGE };
}

/* ─────────────────────────────── the builder's signed actions ─────────────────────────────── */

/** The wallet, nonce and time every signed request carries, before the signature is looked at. */
function readSigned(b: Record<string, unknown>): { ok: true; wallet: string; nonce: string; ts: number } | Fail {
  if (typeof b.wallet !== "string" || !isAddress(b.wallet, { strict: false })) return fail("bad wallet", 400);
  if (!isNonce(b.nonce) || !tsFresh(b.ts, Date.now())) return fail("stale or bad nonce", 400);
  return { ok: true, wallet: b.wallet.toLowerCase(), nonce: b.nonce, ts: Number(b.ts) };
}
async function admit(s: { wallet: string; nonce: string }, message: string, signature: unknown): Promise<Fail | null> {
  if (!(await verify("base", s.wallet, message, signature))) return fail("signature does not match", 401);
  if (!(await consumeNonce(s.nonce, s.wallet))) return fail("nonce already used", 401);
  return null;
}

export async function myProjects(b: Record<string, unknown>): Promise<{ ok: true; projects: ProjectPrivate[] } | Fail> {
  const db = maybeDb();
  if (!db) return fail("db unconfigured", 503);
  if (projectsMode() === "off") return fail("project listings are not open yet", 503);
  const s = readSigned(b);
  if (!s.ok) return s;
  const refused = await admit(s, buildMyProjectsMessage(s), b.signature);
  if (refused) return refused;
  const rows = await db<Row[]>`${withCounts(db)} WHERE p.owner = ${s.wallet} ORDER BY p.created_at DESC`;
  return { ok: true, projects: rows.map(privateOf) };
}

async function verifiedProfile(db: Db, wallet: string): Promise<boolean> {
  const rows = await db`SELECT 1 FROM bb_profiles WHERE wallet = ${wallet} AND x_status = 'verified' AND NOT hidden AND deleted_at IS NULL`;
  return rows.length > 0;
}
/** A project may only name a token its own wallet launched here. */
async function launchedBy(db: Db, token: string, wallet: string): Promise<boolean> {
  const t = tokenParts(token);
  if (!t) return false;
  const rows = await db`SELECT 1 FROM bb_launches WHERE chain_id = ${chainIdOf(t.chain)} AND token = ${t.address} AND launcher = ${wallet}`;
  return rows.length > 0;
}

/** `submit` a new project, `edit` one's own, or `remove` it from the directory (an edit lists it again, for review). */
export async function projectAction(b: Record<string, unknown>): Promise<{ ok: true; slug: string; status: ProjectStatus; review: boolean } | Fail> {
  const db = maybeDb();
  if (!db) return fail("db unconfigured", 503);
  if (projectsMode() === "off") return fail("project listings are not open yet", 503);
  if (!isProjectAction(b.action)) return fail("bad action", 400);
  const action = b.action;
  const s = readSigned(b);
  if (!s.ok) return s;
  const slug = action === "submit" ? undefined : b.slug;
  if (slug !== undefined && !isSlug(slug)) return fail("bad project", 400);
  if (action !== "submit" && slug === undefined) return fail("bad project", 400);
  let f: ProjectFields | undefined;
  if (action !== "remove") {
    const read = readProjectFields(b);
    if (!read.ok) return fail(read.error, 400);
    f = read.value;
  }
  const refused = await admit(s, buildProjectMessage({ ...s, action, slug, fields: f }), b.signature);
  if (refused) return refused;

  if (action === "remove") {
    // a hidden project stays the admins' decision: removing it must not be a way back in through an edit
    const rows = await db`UPDATE bb_projects SET status = 'removed', featured = false, proposed = NULL, rev = rev + 1, updated_at = now() WHERE slug = ${slug!} AND owner = ${s.wallet} AND status <> 'hidden' RETURNING id`;
    if (rows.length === 0) return fail("no such project of yours", 404);
    forgetProjects();
    return { ok: true, slug: slug!, status: "removed", review: false };
  }

  const fields = f!;
  if (!(await verifiedProfile(db, s.wallet))) return fail("listing a project needs an openlaunch profile with a verified X account", 403);
  if (fields.token && !(await launchedBy(db, fields.token, s.wallet))) return fail("the token must be one this wallet launched on openlaunch", 400);
  const t = tokenParts(fields.token);
  const tokenChain = t ? chainIdOf(t.chain) : null;
  const tokenAddress = t ? t.address : null;

  const done = await db.begin(async (tx) => {
    const sql = tx as unknown as Db;
    if (action === "submit") {
      // the cap and the insert under one per-wallet lock; the slug pick under one of its own
      await sql`SELECT pg_advisory_xact_lock(hashtext(${`project:${s.wallet}`}))`;
      const [own] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM bb_projects WHERE owner = ${s.wallet}`;
      if (own.n >= PROJECTS_PER_WALLET) return fail(`a wallet may list ${PROJECTS_PER_WALLET} projects: edit one you have`, 429);
      await sql`SELECT pg_advisory_xact_lock(hashtext('project-slug'))`;
      const base = slugOf(fields.name) || "project";
      const taken = new Set((await sql<{ slug: string }[]>`SELECT slug FROM bb_projects WHERE slug = ${base} OR slug LIKE ${`${base}-%`}`).map((r) => r.slug));
      let made = base;
      for (let i = 2; taken.has(made); i++) made = `${base}-${i}`;
      await sql`
        INSERT INTO bb_projects (slug, owner, name, tagline, description, category, website, repo, x_handle, logo_key, banner_key, token_chain, token)
        VALUES (${made}, ${s.wallet}, ${fields.name}, ${fields.tagline}, ${fields.description}, ${fields.category}, ${fields.website}, ${fields.repo || null}, ${fields.x_handle || null}, ${fields.logo_key}, ${fields.banner_key || null}, ${tokenChain}, ${tokenAddress})`;
      return { ok: true as const, slug: made, status: "pending" as const, review: true };
    }
    const [cur] = await sql<Row[]>`SELECT * FROM bb_projects WHERE slug = ${slug!} AND owner = ${s.wallet} FOR UPDATE`;
    if (!cur) return fail("no such project of yours", 404);
    if (cur.status === "hidden") return fail("openlaunch hid this project: it cannot be edited", 403);
    if (cur.status === "live") {
      // the text and pictures change at once; a new name or link waits for an admin while the page keeps the approved one
      const proposed = sameIdentity(identityOf(fieldsOf(cur)), identityOf(fields)) ? null : identityOf(fields);
      await sql`
        UPDATE bb_projects SET tagline = ${fields.tagline}, description = ${fields.description}, category = ${fields.category}, logo_key = ${fields.logo_key}, banner_key = ${fields.banner_key || null},
               proposed = ${proposed ? sql.json(proposed) : null}, reason = NULL, rev = rev + 1, updated_at = now() WHERE id = ${cur.id}`;
      return { ok: true as const, slug: cur.slug, status: "live" as const, review: proposed !== null };
    }
    await sql`
      UPDATE bb_projects SET name = ${fields.name}, tagline = ${fields.tagline}, description = ${fields.description}, category = ${fields.category}, website = ${fields.website}, repo = ${fields.repo || null},
             x_handle = ${fields.x_handle || null}, logo_key = ${fields.logo_key}, banner_key = ${fields.banner_key || null}, token_chain = ${tokenChain}, token = ${tokenAddress},
             status = 'pending', reason = NULL, proposed = NULL, rev = rev + 1, updated_at = now() WHERE id = ${cur.id}`;
    return { ok: true as const, slug: cur.slug, status: "pending" as const, review: true };
  });
  if (done.ok) forgetProjects();
  return done;
}

/* ─────────────────────────────── the admin's decision ─────────────────────────────── */

/**
 * approve: a pending, rejected or hidden project goes live, or a live one takes its proposed name and links.
 * reject: a pending project is turned down, or a live one keeps what it had. hide: off the site, and no longer editable.
 * Decided on the exact `rev` the admin read: an edit made meanwhile answers 409, never slips through.
 */
export async function reviewProject(b: Record<string, unknown>): Promise<{ ok: true; status: ProjectStatus } | Fail> {
  const db = maybeDb();
  if (!db) return fail("db unconfigured", 503);
  const s = readSigned(b);
  if (!s.ok) return s;
  if (!isProjectDecision(b.decision)) return fail("bad decision", 400);
  const decision = b.decision;
  const rev = Number(b.rev);
  if (!isSlug(b.slug) || !Number.isSafeInteger(rev) || rev < 1) return fail("bad project", 400);
  const slug = b.slug;
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  if (reason.length > PROJECT_REASON_MAX) return fail(`the reason is over ${PROJECT_REASON_MAX} characters`, 400);
  if ((decision === "reject" || decision === "hide") && !reason) return fail("say why: the builder sees it", 400);
  if (!adminWallets().has(s.wallet)) return fail("admin only", 403);
  const refused = await admit(s, buildProjectReviewMessage({ ...s, decision, slug, rev, reason }), b.signature);
  if (refused) return refused;

  const done = await db.begin(async (tx) => {
    const sql = tx as unknown as Db;
    const [cur] = await sql<Row[]>`SELECT * FROM bb_projects WHERE slug = ${slug} FOR UPDATE`;
    if (!cur || cur.status === "removed") return fail("no such project", 404);
    if (cur.rev !== rev) return fail("the builder changed this project meanwhile: read it again", 409);
    const waiting = cur.status === "live" && cur.proposed !== null;
    if (decision === "feature" || decision === "unfeature") {
      if (cur.status !== "live") return fail("only a live project can be featured", 409);
      await sql`UPDATE bb_projects SET featured = ${decision === "feature"} WHERE id = ${cur.id}`;
      return { ok: true as const, status: cur.status };
    }
    if (decision === "hide") {
      await sql`UPDATE bb_projects SET status = 'hidden', reason = ${reason}, featured = false, rev = rev + 1, updated_at = now() WHERE id = ${cur.id}`;
      return { ok: true as const, status: "hidden" as const };
    }
    if (decision === "reject") {
      if (!waiting && cur.status !== "pending") return fail("nothing here waits for a decision", 409);
      const status = waiting ? ("live" as const) : ("rejected" as const);
      await sql`UPDATE bb_projects SET status = ${status}, reason = ${reason}, proposed = NULL, rev = rev + 1, updated_at = now() WHERE id = ${cur.id}`;
      return { ok: true as const, status };
    }
    if (cur.status === "live" && !waiting) return fail("nothing here waits for a decision", 409);
    const next = cur.proposed ?? identityOf(fieldsOf(cur));
    const t = tokenParts(next.token);
    await sql`
      UPDATE bb_projects SET name = ${next.name}, website = ${next.website}, repo = ${next.repo || null}, x_handle = ${next.x_handle || null}, token_chain = ${t ? chainIdOf(t.chain) : null}, token = ${t ? t.address : null},
             status = 'live', reason = NULL, proposed = NULL, listed_at = COALESCE(listed_at, now()), rev = rev + 1, updated_at = now() WHERE id = ${cur.id}`;
    return { ok: true as const, status: "live" as const };
  });
  if (done.ok) forgetProjects();
  return done;
}

/* ─────────────────────────────── views and clicks ─────────────────────────────── */

let lastPrune = 0;

/**
 * Count a view (once per visitor and UTC day) or a click to the project's site (once per visitor and half hour), only
 * for a live project. The visitor's hash is mixed with the project, so two projects' visitors never link.
 */
export async function recordProjectSeen(seen: ProjectSeen, visitorHash: string, nowMs = Date.now()): Promise<boolean> {
  const db = maybeDb();
  if (!db || projectsMode() !== "on") return false;
  const visitor = createHash("sha256").update(`${visitorHash}|project:${seen.slug}`).digest("hex").slice(0, 32);
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const view = seen.kind === "view" ? 1 : 0;
  const rows = await db`
    WITH hit AS (
      INSERT INTO bb_project_hits (project_id, kind, visitor, slot)
      SELECT p.id, ${seen.kind}, ${visitor}, ${hitSlot(seen.kind, nowMs)}::timestamptz FROM bb_projects p WHERE p.slug = ${seen.slug} AND p.status = 'live'
      ON CONFLICT DO NOTHING RETURNING project_id
    )
    INSERT INTO bb_project_daily AS d (project_id, day, views, clicks)
    SELECT hit.project_id, ${day}::text::date, ${view}::int, ${1 - view}::int FROM hit
    ON CONFLICT (project_id, day) DO UPDATE SET views = d.views + EXCLUDED.views, clicks = d.clicks + EXCLUDED.clicks
    RETURNING 1`;
  return rows.length > 0;
}

/**
 * Drop the visitor rows older than 2 days, hourly, from the background loop: with no visitors, or with the directory
 * switched off again, they still go. A failed try is made again on the next tick.
 */
export async function pruneProjectHits(nowMs = Date.now()): Promise<void> {
  const db = maybeDb();
  if (!db || nowMs - lastPrune < 3_600_000) return;
  const before = lastPrune;
  lastPrune = nowMs;
  try {
    await db`DELETE FROM bb_project_hits WHERE slot < now() - interval '2 days'`;
  } catch (err) {
    lastPrune = before;
    throw err;
  }
}
