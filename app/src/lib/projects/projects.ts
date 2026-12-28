import { isAddress } from "viem";
import { CHAIN_KEYS, isChainKey, type ChainKey } from "../chainKeys.ts";
import { storedImageKey } from "../launchpad/images.ts";
import { parseXHandle } from "../launchpad/xHandle.ts";
import { cleanText } from "../profiles/validate.ts";

/**
 * The project directory's rules, pure so the form, the server and the tests share them. Builders list their own
 * projects (docs/projects.md); an admin approves each one before it is public. Views and clicks are shown as facts and
 * never decide the order.
 */
export const PROJECT_NAME_MAX = 40;
export const PROJECT_TAGLINE_MAX = 90;
export const PROJECT_DESCRIPTION_MAX = 1_500;
export const PROJECT_URL_MAX = 200;
export const PROJECT_REASON_MAX = 300;
/** Projects one wallet may have in any state, so the review queue cannot be flooded by one builder. */
export const PROJECTS_PER_WALLET = 5;
/** Counts show from here up, so a new project never reads as an empty one. */
export const PROJECT_COUNT_MIN = 10;
export const PROJECT_CLICK_SLOT_MS = 30 * 60_000;

export const PROJECT_CATEGORIES = [
  { id: "apps", label: "Apps" },
  { id: "defi", label: "DeFi" },
  { id: "tools", label: "Developer tools" },
  { id: "ai", label: "AI and agents" },
  { id: "games", label: "Games" },
  { id: "social", label: "Social" },
  { id: "infra", label: "Infrastructure" },
  { id: "other", label: "Other" },
] as const;
export type ProjectCategory = (typeof PROJECT_CATEGORIES)[number]["id"];
export function isProjectCategory(v: unknown): v is ProjectCategory {
  return PROJECT_CATEGORIES.some((c) => c.id === v);
}
export function categoryLabel(id: string): string {
  return PROJECT_CATEGORIES.find((c) => c.id === id)?.label ?? "Other";
}

/**
 * The PROJECTS switch. "invite": only the submit page works, by its link, so builders can list before the directory
 * opens. "on": everything. Anything else is off.
 */
export type ProjectsMode = "off" | "invite" | "on";
export function projectsModeOf(env: string | undefined): ProjectsMode {
  const v = env?.trim().toLowerCase();
  return v === "on" || v === "invite" ? v : "off";
}

export type ProjectStatus = "pending" | "live" | "rejected" | "hidden" | "removed";
/** The parts a visitor trusts: changing one on a live project waits for an admin. */
export type ProjectIdentity = { name: string; website: string; repo: string; x_handle: string; token: string };
export type ProjectFields = ProjectIdentity & { tagline: string; description: string; category: ProjectCategory; logo_key: string; banner_key: string };

/** An https link on a public host name, normalized; null when it is not one. */
export function projectUrl(raw: unknown): string | null {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s || s.length > PROJECT_URL_MAX) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  // a name with a letter in its last label: no IP address, no bare "localhost"
  if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(host) || /\.(?:local|localhost|internal|test|invalid)$/.test(host)) return null;
  return u.href.length <= PROJECT_URL_MAX ? u.href : null;
}

/** "base:0x…" for a token launched here; "" for none; null when it is neither. */
export function projectToken(raw: unknown): string | null {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return "";
  const [chain, address, more] = s.split(":");
  return more === undefined && isChainKey(chain) && isAddress(address ?? "", { strict: false }) ? `${chain}:${address.toLowerCase()}` : null;
}
export function tokenParts(token: string | null | undefined): { chain: ChainKey; address: string } | null {
  const t = projectToken(token);
  if (!t) return null;
  const [chain, address] = t.split(":");
  return { chain: CHAIN_KEYS.find((c) => c === chain)!, address };
}

function imageKeyOf(raw: unknown): string | null {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return "";
  return /^t\/[0-9a-f]{48}\.webp$/.test(s) ? s : storedImageKey(s);
}
export function projectImageUrl(key: string | null | undefined): string | null {
  return key && /^t\/[0-9a-f]{48}\.webp$/.test(key) ? `/api/launch/image/${key}` : null;
}

/** Validate and normalize the whole form. The browser signs these normalized values and the server stores them. */
export function readProjectFields(f: Record<string, unknown>): { ok: true; value: ProjectFields } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  const name = cleanText(f.name, PROJECT_NAME_MAX);
  if (!name) return bad("name: required");
  const tagline = cleanText(f.tagline, PROJECT_TAGLINE_MAX);
  if (!tagline) return bad("one-liner: required");
  const description = cleanText(f.description, PROJECT_DESCRIPTION_MAX, { multiline: true });
  if (!description) return bad("description: required");
  if ([name, tagline, description].some((v) => /<[a-z!/]/i.test(v))) return bad("text: no HTML");
  if (/\bverified\b/i.test(name)) return bad("name: cannot say verified");
  if (!isProjectCategory(f.category)) return bad("category: pick one");
  const website = projectUrl(f.website);
  if (!website) return bad("website: a public https link");
  const repo = f.repo ? projectUrl(f.repo) : "";
  if (repo === null) return bad("source code: a public https link");
  const x = parseXHandle(f.x_handle);
  if (!x.ok) return bad(x.error);
  const token = projectToken(f.token);
  if (token === null) return bad("token: pick one you launched here");
  const logo_key = imageKeyOf(f.logo_key);
  if (!logo_key) return bad("logo: upload a picture");
  const banner_key = imageKeyOf(f.banner_key);
  if (banner_key === null) return bad("banner: upload a picture");
  return { ok: true, value: { name, tagline, description, category: f.category, website, repo, x_handle: x.handle, token, logo_key, banner_key } };
}

export function identityOf(f: ProjectIdentity): ProjectIdentity {
  return { name: f.name, website: f.website, repo: f.repo, x_handle: f.x_handle, token: f.token };
}
export function sameIdentity(a: ProjectIdentity, b: ProjectIdentity): boolean {
  return a.name === b.name && a.website === b.website && a.repo === b.repo && a.x_handle.toLowerCase() === b.x_handle.toLowerCase() && a.token === b.token;
}

/** Paths under /projects that are pages of their own. */
const RESERVED_SLUGS = new Set(["submit", "new", "edit", "mine", "admin", "api"]);
/** A URL name from the project's name; "" when nothing usable is left (a name with no Latin letters or digits). */
export function slugOf(name: string): string {
  const s = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "");
  return RESERVED_SLUGS.has(s) ? `${s}-project` : s;
}
export function isSlug(v: unknown): v is string {
  return typeof v === "string" && v.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);
}
export const projectPath = (slug: string) => `/projects/${slug}`;

/* ─────────────────────────────── signed messages ─────────────────────────────── */

type Signed = { wallet: string; nonce: string; ts: number };
const signedTail = (p: Signed) => [`Wallet: ${p.wallet.toLowerCase()}`, `Nonce: ${p.nonce}`, `Issued: ${new Date(p.ts).toISOString()}`];

export const PROJECT_ACTIONS = ["submit", "edit", "remove"] as const;
export type ProjectAction = (typeof PROJECT_ACTIONS)[number];
export function isProjectAction(v: unknown): v is ProjectAction {
  return typeof v === "string" && (PROJECT_ACTIONS as readonly string[]).includes(v);
}
/** What a builder signs: every stored field is in it. The free text comes last, so it cannot pass for another line. */
export function buildProjectMessage(p: Signed & { action: ProjectAction; slug?: string; fields?: ProjectFields }): string {
  const f = p.fields;
  return [
    "openlaunch.lol project listing",
    "",
    `Action: ${p.action}`,
    ...(p.slug ? [`Project: ${p.slug}`] : []),
    ...signedTail(p),
    ...(f ? [`Name: ${f.name}`, `One-liner: ${f.tagline}`, `Category: ${f.category}`, `Website: ${f.website}`, `Source: ${f.repo || "-"}`, `X: ${f.x_handle || "-"}`, `Token: ${f.token || "-"}`, `Logo: ${f.logo_key}`, `Banner: ${f.banner_key || "-"}`, `About: ${f.description}`] : []),
  ].join("\n");
}
/** Signed to read one's own listings, since unpublished ones are private. */
export function buildMyProjectsMessage(p: Signed): string {
  return ["openlaunch.lol: show my project listings", "", ...signedTail(p)].join("\n");
}

export const PROJECT_DECISIONS = ["approve", "reject", "hide", "feature", "unfeature"] as const;
export type ProjectDecision = (typeof PROJECT_DECISIONS)[number];
export function isProjectDecision(v: unknown): v is ProjectDecision {
  return typeof v === "string" && (PROJECT_DECISIONS as readonly string[]).includes(v);
}
/** What an admin signs. `rev` names the exact version they read. */
export function buildProjectReviewMessage(p: Signed & { decision: ProjectDecision; slug: string; rev: number; reason: string }): string {
  return ["openlaunch.lol project review", "", `Decision: ${p.decision}`, `Project: ${p.slug}`, `Version: ${p.rev}`, `Reason: ${p.reason || "-"}`, ...signedTail(p)].join("\n");
}

/* ─────────────────────────────── counts ─────────────────────────────── */

export type ProjectSeen = { kind: "view" | "click"; slug: string };
export function parseProjectSeen(b: Record<string, unknown> | null): ProjectSeen | null {
  return b && (b.kind === "view" || b.kind === "click") && isSlug(b.slug) ? { kind: b.kind, slug: b.slug } : null;
}
/** The slot a hit counts once in: the UTC day for a view, the half hour for a click. */
export function hitSlot(kind: ProjectSeen["kind"], nowMs: number): string {
  const size = kind === "view" ? 86_400_000 : PROJECT_CLICK_SLOT_MS;
  return new Date(Math.floor(nowMs / size) * size).toISOString();
}
/** "1,204 views", or null under PROJECT_COUNT_MIN. */
export function countLabel(n: number, one: string): string | null {
  return n >= PROJECT_COUNT_MIN ? `${n.toLocaleString("en-US")} ${one}s` : null;
}
