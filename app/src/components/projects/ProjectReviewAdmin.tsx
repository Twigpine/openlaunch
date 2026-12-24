"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useConfig } from "wagmi";
import { useAdminAccount } from "@/components/admin/AdminAccount";
import { btn, card } from "@/components/ui";
import { CHAINS, shortAddr } from "@/lib/chainPublic";
import { friendlyError } from "@/lib/errors";
import { nowMs } from "@/lib/launchpad/time";
import { nonce } from "@/lib/nonce";
import { PROJECT_REASON_MAX, buildProjectReviewMessage, categoryLabel, projectImageUrl, tokenParts, type ProjectDecision, type ProjectIdentity, type ProjectsMode } from "@/lib/projects/projects";
import type { ProjectPrivate } from "@/lib/projects/server";
import { walletOnChain } from "@/lib/walletOnChain";

/** A project's name and links, each spelled out in full so the reviewer reads what a visitor would be sent to. */
function Identity({ p }: { p: ProjectIdentity }) {
  const link = (href: string) => <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="break-all underline">{href}</a>;
  const t = tokenParts(p.token);
  return (
    <p className="text-xs text-body">
      <strong className="text-ink">{p.name}</strong> · {link(p.website)}
      {p.repo ? <> · {link(p.repo)}</> : null}
      {p.x_handle ? <> · {link(`https://x.com/${p.x_handle}`)}</> : null}
      {t ? <> · <a href={`/t/${t.chain}/${t.address}`} className="underline">token {t.chain}:{shortAddr(t.address)}</a></> : null}
    </p>
  );
}

type Queue = { mode: ProjectsMode; projects: ProjectPrivate[]; has_more: boolean; page_size: number };

/** The project directory for moderators: what waits for a decision first. Each decision covers the version on screen. */
export default function ProjectReviewAdmin() {
  const { address } = useAdminAccount();
  const config = useConfig();
  const [data, setData] = useState<(Queue & { offset: number }) | null>(null);
  const latest = useRef(0);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // only the newest request may change the panel, and `data.offset` is always the page on screen
  const load = useCallback(async (offset: number) => {
    const mine = ++latest.current;
    try {
      const res = await fetch(`/api/projects/queue?offset=${offset}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`request failed (HTTP ${res.status})`);
      const queue = (await res.json()) as Queue;
      if (mine === latest.current) setData({ ...queue, offset });
    } catch (e) {
      if (mine === latest.current) setMsg({ ok: false, text: `Could not load the projects: ${friendlyError(e)}` });
    }
  }, []);
  useEffect(() => {
    const id = setTimeout(() => void load(0), 0);
    return () => clearTimeout(id);
  }, [load]);

  async function decide(p: ProjectPrivate, decision: ProjectDecision) {
    if (!address || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const s = { decision, slug: p.slug, rev: p.rev, reason: (reasons[p.slug] ?? "").trim(), wallet: address, nonce: nonce(), ts: nowMs() };
      const wallet = await walletOnChain(config, CHAINS.base.id);
      const signature = await wallet.signMessage({ message: buildProjectReviewMessage(s) });
      const res = await fetch("/api/projects/review", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...s, signature }) });
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(d.error ?? `request failed (HTTP ${res.status})`);
      setReasons((r) => ({ ...r, [p.slug]: "" }));
      setMsg({ ok: true, text: `${p.name}: ${decision}` });
    } catch (e) {
      setMsg({ ok: false, text: friendlyError(e) });
    } finally {
      await load(data?.offset ?? 0);
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3" aria-labelledby="project-review-heading">
      <h2 id="project-review-heading" className="text-lg font-semibold text-ink">Projects</h2>
      {data ? <p className="text-xs text-muted">{data.mode === "on" ? "The directory is open." : data.mode === "invite" ? "Invite mode: builders can list by the /projects/submit link; the directory is not public yet." : "The directory is off (PROJECTS)."}</p> : null}
      {data?.projects.length === 0 ? <p className={`${card} p-6 text-sm text-muted`}>No projects.</p> : null}
      {data?.projects.map((p) => {
        const waiting = p.status === "pending" || (p.status === "live" && p.proposed !== null);
        const logo = projectImageUrl(p.logo_key);
        const banner = projectImageUrl(p.banner_key);
        const reason = (reasons[p.slug] ?? "").trim();
        return (
          <div key={p.slug} className={`${card} space-y-2 p-4 text-sm`}>
            <div className="flex flex-wrap items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- our own store */}
              {logo ? <img src={logo} alt="" width={36} height={36} className="rounded-lg border border-line" /> : null}
              <span className="font-semibold text-ink">{p.name}</span>
              <span className="font-mono text-[11px] text-muted">{p.status}{waiting ? " · needs a decision" : ""}{p.featured ? " · featured" : ""} · {categoryLabel(p.category)} · {p.views} views · {p.clicks} clicks ({p.clicks_30d} in 30 days)</span>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element -- our own store */}
            {banner ? <img src={banner} alt="" className="aspect-[3/1] w-full rounded-lg border border-line object-cover" /> : null}
            <Identity p={p} />
            {p.proposed ? <div className="rounded-lg border border-warm/40 bg-warm-soft p-3"><p className="mb-1 text-xs font-semibold text-warm-ink">Wants to change to</p><Identity p={p.proposed} /></div> : null}
            <p className="text-xs text-body">by <a href={`/u/${p.owner}`} className="underline">{shortAddr(p.owner)}</a> · {p.tagline}</p>
            <details className="text-xs text-body"><summary className="cursor-pointer text-muted">Description</summary><p className="mt-2 whitespace-pre-wrap break-words">{p.description}</p></details>
            {p.reason ? <p className="text-xs text-muted">Last reason: {p.reason}</p> : null}
            <div className="flex flex-wrap gap-2">
              <input aria-label={`Reason for ${p.name}`} value={reasons[p.slug] ?? ""} onChange={(e) => setReasons((r) => ({ ...r, [p.slug]: e.target.value }))} placeholder="Reason to reject or hide (the builder sees it)" maxLength={PROJECT_REASON_MAX} className="min-h-9 min-w-0 flex-1 rounded-lg border border-line bg-paper px-3 text-xs text-ink" />
              {waiting || p.status !== "live" ? <button type="button" disabled={!address || busy} onClick={() => void decide(p, "approve")} className={btn.primarySm}>{p.status === "live" ? "Approve change" : "Approve"}</button> : null}
              {waiting ? <button type="button" disabled={!address || busy || !reason} onClick={() => void decide(p, "reject")} className={btn.secondarySm}>{p.status === "live" ? "Reject change" : "Reject"}</button> : null}
              {p.status === "live" ? <button type="button" disabled={!address || busy} onClick={() => void decide(p, p.featured ? "unfeature" : "feature")} className={btn.secondarySm}>{p.featured ? "Unfeature" : "Feature"}</button> : null}
              {p.status !== "hidden" ? <button type="button" disabled={!address || busy || !reason} onClick={() => void decide(p, "hide")} className={btn.dangerSm}>Hide</button> : null}
            </div>
          </div>
        );
      })}
      {data && (data.offset > 0 || data.has_more) ? (
        <div className="flex gap-2">
          <button type="button" disabled={busy || data.offset === 0} onClick={() => void load(Math.max(0, data.offset - data.page_size))} className={btn.secondarySm}>Previous</button>
          <button type="button" disabled={busy || !data.has_more} onClick={() => void load(data.offset + data.page_size)} className={btn.secondarySm}>Next</button>
        </div>
      ) : null}
      {msg ? <p role="status" className={`text-xs ${msg.ok ? "text-up" : "text-down-ink"}`}>{msg.text}</p> : null}
    </section>
  );
}
