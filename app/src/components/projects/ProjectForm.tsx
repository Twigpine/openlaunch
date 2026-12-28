"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useConfig } from "wagmi";
import ImageUpload from "@/components/launchpad/ImageUpload";
import { useName } from "@/components/profile/Who";
import { btn, card, helper, input, label } from "@/components/ui";
import { CHAINS, CHAIN_LABELS, isChainKey } from "@/lib/chainPublic";
import { friendlyError } from "@/lib/errors";
import { nowMs } from "@/lib/launchpad/time";
import { nonce } from "@/lib/nonce";
import { EMPTY_DRAFT, applyUpload, newDraft, nextOwner, type Draft, type FormOwner } from "@/lib/projects/draft";
import { allLaunches, type LaunchesRead } from "@/lib/projects/launches";
import {
  PROJECT_CATEGORIES,
  PROJECT_DESCRIPTION_MAX,
  PROJECT_NAME_MAX,
  PROJECT_TAGLINE_MAX,
  PROJECT_URL_MAX,
  buildMyProjectsMessage,
  buildProjectMessage,
  projectImageUrl,
  projectPath,
  readProjectFields,
  type ProjectAction,
  type ProjectFields,
} from "@/lib/projects/projects";
import type { ProjectPrivate } from "@/lib/projects/server";
import { useHydratedAccount } from "@/lib/useHydratedAccount";
import { walletOnChain } from "@/lib/walletOnChain";

/** What the builder edits: a live project with a change in review opens on the change, not on the page's old values. */
function draftOf(p: ProjectPrivate): Draft {
  const f = { ...p, ...(p.proposed ?? {}) };
  const url = (key: string) => (key ? new URL(projectImageUrl(key) ?? "", window.location.origin).href : "");
  return newDraft({ name: f.name, tagline: f.tagline, description: f.description, category: f.category, website: f.website, repo: f.repo, x_handle: f.x_handle, token: f.token, logo_key: url(f.logo_key), banner_key: url(f.banner_key) });
}

function statusText(p: ProjectPrivate): string {
  if (p.status === "live") return p.proposed ? "Live. Your new name or links are waiting for review." : "Live";
  if (p.status === "pending") return "Waiting for review";
  if (p.status === "rejected") return "Not approved: edit it to send it again";
  if (p.status === "hidden") return "Hidden by openlaunch";
  return "Removed: edit it to send it again";
}

/**
 * List a project, and manage one's own: every step is a free signature on Base, nothing is paid. The browser signs the
 * same normalized values the server stores (readProjectFields).
 */
export default function ProjectForm({ open }: { open: boolean }) {
  const { address } = useHydratedAccount();
  const [owner, setOwner] = useState<FormOwner>({ wallet: null, key: 0 });
  const now = nextOwner(owner, address);
  if (now !== owner) setOwner(now);
  // another wallet gets a form of its own: nothing the first one was editing or still sending reaches it
  return <WalletProjects key={now.key} open={open} />;
}

function WalletProjects({ open }: { open: boolean }) {
  const config = useConfig();
  const { address } = useHydratedAccount();
  const who = useName(address);
  const [f, setF] = useState<Draft>(EMPTY_DRAFT);
  const [editing, setEditing] = useState<string | null>(null);
  const [mine, setMine] = useState<{ wallet: string; projects: ProjectPrivate[] } | null>(null);
  const [launches, setLaunches] = useState<(LaunchesRead & { wallet: string }) | null>(null);
  const [readingMore, setReadingMore] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: Exclude<keyof Draft, "gen" | "logo_busy" | "banner_busy">) => (v: string) => setF((d) => ({ ...d, [k]: v }));

  const uploading = f.logo_busy || f.banner_busy;
  const upload = (patch: Parameters<typeof applyUpload>[2]) => setF((d) => applyUpload(d, f.gen, patch));

  useEffect(() => {
    if (!address) return;
    let gone = false;
    void allLaunches(address).then((r) => (gone ? undefined : setLaunches({ wallet: address, ...r })));
    return () => {
      gone = true;
    };
  }, [address]);
  /** Go on with a token list that stopped early; what it already has stays in the choice. */
  async function moreLaunches() {
    if (!launches || readingMore) return;
    setReadingMore(true);
    setLaunches({ wallet: launches.wallet, ...(await allLaunches(launches.wallet, launches)) });
    setReadingMore(false);
  }

  // another wallet's private list never stays on screen after a switch
  const listed = mine && mine.wallet === address ? mine.projects : null;
  const tokens = launches && launches.wallet === address ? launches.launches : [];

  async function sign(build: (s: { wallet: string; nonce: string; ts: number }) => string) {
    const s = { wallet: address!, nonce: nonce(), ts: nowMs() };
    const wallet = await walletOnChain(config, CHAINS.base.id);
    return { ...s, signature: await wallet.signMessage({ message: build(s) }) };
  }
  async function post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(d.error ?? `request failed (HTTP ${res.status})`);
    return d;
  }
  async function run(work: () => Promise<void>) {
    if (!address || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await work();
    } catch (e) {
      setMsg({ ok: false, text: friendlyError(e) });
    } finally {
      setBusy(false);
    }
  }

  const load = () => run(async () => {
    const d = await post<{ projects: ProjectPrivate[] }>("/api/projects/mine", await sign(buildMyProjectsMessage));
    setMine({ wallet: address!, projects: d.projects });
  });

  const send = (action: ProjectAction, slug?: string) => run(async () => {
    let fields: ProjectFields | undefined;
    if (action !== "remove") {
      const read = readProjectFields(f);
      if (!read.ok) throw new Error(read.error);
      fields = read.value;
    }
    const s = await sign((x) => buildProjectMessage({ ...x, action, slug, fields }));
    const d = await post<{ slug: string; review: boolean }>("/api/projects", { ...s, action, slug, ...fields });
    setMine(null);
    setRemoving(null);
    if (action !== "remove" || editing === slug) {
      setEditing(null);
      setF(newDraft());
    }
    setMsg({ ok: true, text: action === "remove" ? "Removed from the directory." : d.review ? "Sent. A person reviews it before it shows." : "Saved. Your page is updated." });
  });

  function edit(p: ProjectPrivate) {
    setF(draftOf(p));
    setEditing(p.slug);
    setMsg(null);
    document.getElementById("project-form")?.scrollIntoView({ block: "start" });
  }

  return (
    <div className="space-y-6">
      <section className={`${card} space-y-3 p-5`} aria-labelledby="my-projects">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="my-projects" className="text-base font-semibold text-ink">Your projects</h2>
          <button type="button" onClick={() => void load()} disabled={!address || busy} className={btn.secondarySm}>{listed ? "Refresh" : "Show my projects"}</button>
        </div>
        {listed === null ? <p className="text-sm text-muted">Already listed one? Sign to see its status, edit it or remove it.</p> : null}
        {listed?.length === 0 ? <p className="text-sm text-muted">None yet.</p> : null}
        {listed?.length ? (
          <ul className="divide-y divide-line">
            {listed.map((p) => (
              <li key={p.slug} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">{p.status === "live" && open ? <Link href={projectPath(p.slug)} className="hover:underline underline-offset-2">{p.name}</Link> : p.name}</p>
                  <p className="text-xs text-muted">{statusText(p)}{p.status === "live" ? ` · ${p.views.toLocaleString("en-US")} views · ${p.clicks.toLocaleString("en-US")} clicks` : ""}</p>
                  {p.reason ? <p className="mt-1 text-xs text-warm-ink">openlaunch: {p.reason}</p> : null}
                </div>
                {p.status !== "hidden" ? (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => edit(p)} disabled={busy} className={btn.secondarySm}>Edit</button>
                    {p.status !== "removed" ? (
                      <button type="button" onClick={() => (removing === p.slug ? void send("remove", p.slug) : setRemoving(p.slug))} disabled={busy} className={btn.dangerSm}>{removing === p.slug ? "Confirm remove" : "Remove"}</button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <form id="project-form" className={`${card} scroll-mt-28 p-5`} onSubmit={(e) => { e.preventDefault(); void send(editing ? "edit" : "submit", editing ?? undefined); }}>
        {/* locked while a save is signed and sent: what is typed then would be neither saved nor kept */}
        <fieldset disabled={busy} className="min-w-0 space-y-5">
          <h2 className="text-base font-semibold text-ink">{editing ? "Edit your project" : "List a project"}</h2>
          {address && !who?.v ? <p className="rounded-xl border border-warm/40 bg-warm-soft px-4 py-3 text-sm text-warm-ink">You need an openlaunch profile with a verified X account first. <Link href="/me" className="font-semibold underline">Set it up on your dashboard</Link>.</p> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="project-name" className={label}>Name</label>
              <input id="project-name" required maxLength={PROJECT_NAME_MAX} value={f.name} onChange={(e) => set("name")(e.target.value)} className={input} />
            </div>
            <div>
              <label htmlFor="project-category" className={label}>Category</label>
              <select id="project-category" value={f.category} onChange={(e) => set("category")(e.target.value)} className={input}>
                {PROJECT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="project-tagline" className={label}>One-liner</label>
            <input id="project-tagline" required maxLength={PROJECT_TAGLINE_MAX} value={f.tagline} onChange={(e) => set("tagline")(e.target.value)} placeholder="What it does, in one sentence" className={input} />
          </div>
          <div>
            <label htmlFor="project-description" className={label}>Description</label>
            <textarea id="project-description" required maxLength={PROJECT_DESCRIPTION_MAX} value={f.description} onChange={(e) => set("description")(e.target.value)} placeholder="Who it is for, and why you built it" className={`${input} h-auto min-h-36 py-3`} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="project-website" className={label}>Website</label>
              <input id="project-website" required inputMode="url" maxLength={PROJECT_URL_MAX} value={f.website} onChange={(e) => set("website")(e.target.value)} placeholder="https://" className={input} />
            </div>
            <div>
              <label htmlFor="project-repo" className={label}>Source code <span className="font-normal text-muted">· optional</span></label>
              <input id="project-repo" inputMode="url" maxLength={PROJECT_URL_MAX} value={f.repo} onChange={(e) => set("repo")(e.target.value)} placeholder="https://github.com/…" className={input} />
            </div>
            <div>
              <label htmlFor="project-x" className={label}>Project&apos;s X account <span className="font-normal text-muted">· optional</span></label>
              <input id="project-x" maxLength={PROJECT_URL_MAX} value={f.x_handle} onChange={(e) => set("x_handle")(e.target.value)} placeholder="handle" className={input} />
            </div>
            <div>
              <label htmlFor="project-token" className={label}>Token <span className="font-normal text-muted">· optional</span></label>
              <select id="project-token" value={f.token} onChange={(e) => set("token")(e.target.value)} className={input}>
                <option value="">No token</option>
                {/* keep the project's own choice listed while the launches load */}
                {f.token && !tokens.some((t) => `${t.chain}:${t.token}` === f.token) ? <option value={f.token}>Current token</option> : null}
                {tokens.map((t) => <option key={`${t.chain}:${t.token}`} value={`${t.chain}:${t.token}`}>{t.name} ({t.symbol}){isChainKey(t.chain) ? ` on ${CHAIN_LABELS[t.chain]}` : ""}</option>)}
              </select>
              <p className={helper}>Only tokens this wallet launched here.</p>
              {launches && launches.wallet === address && launches.next !== null ? (
                <p role="status" className="mt-1 text-xs text-warm-ink">Your token list did not fully load. <button type="button" disabled={readingMore} onClick={() => void moreLaunches()} className="font-semibold underline">{readingMore ? "Loading…" : "Load the rest"}</button></p>
              ) : null}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className={label}>Logo</p>
              <ImageUpload key={f.gen} value={f.logo_key} onChange={(logo_key) => upload({ logo_key })} onBusy={(logo_busy) => upload({ logo_busy })} wallet={address} compact noun="project" uploadOnly />
            </div>
            <div>
              <p className={label}>Banner <span className="font-normal text-muted">· optional</span></p>
              <ImageUpload key={f.gen} value={f.banner_key} onChange={(banner_key) => upload({ banner_key })} onBusy={(banner_busy) => upload({ banner_busy })} wallet={address} kind="banner" noun="project" uploadOnly />
            </div>
          </div>
          <p className="text-sm text-muted">{editing ? "Text and pictures on a live page change right away. A new name or link shows once a person has reviewed it." : "Free. List only what you built or work on. A person reviews every project before it shows."}</p>
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={!address || busy || uploading} className={btn.primary}>{!address ? "Connect a wallet first" : uploading ? "Uploading…" : busy ? "Working…" : editing ? "Sign and save" : "Sign and send for review"}</button>
            {editing ? <button type="button" disabled={busy} onClick={() => { setEditing(null); setF(newDraft()); }} className={btn.secondary}>Cancel</button> : null}
          </div>
        </fieldset>
      </form>
      {msg ? <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-up" : "text-down-ink"}`}>{msg.text}</p> : null}
    </div>
  );
}
