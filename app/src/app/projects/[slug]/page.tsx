import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ArrowLeft, ArrowUpRight, CodeXml, Coins } from "lucide-react";
import NamesProvider from "@/components/profile/NamesProvider";
import { WhoAvatar, WhoName } from "@/components/profile/Who";
import { ProjectCounts } from "@/components/projects/ProjectCard";
import { ProjectView, ProjectVisit } from "@/components/projects/ProjectSeen";
import shell from "@/components/sections/SectionShell.module.css";
import { btn } from "@/components/ui";
import { CHAIN_LABELS } from "@/lib/chainPublic";
import { BRAND_DOMAIN, BRAND_X } from "@/lib/brand";
import { clampSocial } from "@/lib/launchpad/ogcard";
import { namesFor } from "@/lib/profiles/server";
import { categoryLabel, projectImageUrl, projectPath, tokenParts } from "@/lib/projects/projects";
import { getProject } from "@/lib/projects/server";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ slug: string }> };
const load = cache(getProject);

/** The share image is the file beside this page (opengraph-image.tsx), so none is named here. */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const p = await load((await params).slug);
  if (!p) return { title: "Project not found", robots: { index: false } };
  const title = `${p.name}: ${p.tagline}`;
  const description = clampSocial(p.description.replace(/\s+/g, " "));
  const path = projectPath(p.slug);
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { siteName: BRAND_DOMAIN, type: "website", title, description, url: path },
    twitter: { card: "summary_large_image", site: `@${BRAND_X}`, title, description },
  };
}

/** One project's page: what it is, who listed it, its links, and the views and visits it got here. */
export default async function ProjectPage({ params }: Params) {
  const p = await load((await params).slug);
  if (!p) notFound();
  const known = await namesFor([p.owner]).catch(() => null);
  const logo = projectImageUrl(p.logo_key);
  const banner = projectImageUrl(p.banner_key);
  const token = tokenParts(p.token);
  const listed = p.listed_at ? new Date(p.listed_at).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : null;
  return (
    <NamesProvider names={known ? { [p.owner]: known[p.owner] ?? null } : {}}>
      <main className={shell.page}>
        <ProjectView slug={p.slug} />
        <Link href="/projects" className={shell.textLink}><ArrowLeft size={14} aria-hidden="true" />All projects</Link>
        <article className="mt-3 max-w-3xl overflow-hidden rounded-2xl border border-line bg-card shadow-card">
          {/* eslint-disable-next-line @next/next/no-img-element -- same-origin, already re-encoded */}
          {banner ? <img src={banner} alt="" width={1500} height={500} className="aspect-[3/1] w-full border-b border-line object-cover" /> : null}
          <div className="p-5 sm:p-7">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              {/* eslint-disable-next-line @next/next/no-img-element -- same-origin, already re-encoded */}
              {logo ? <img src={logo} alt="" width={80} height={80} className="size-20 shrink-0 rounded-2xl border border-line object-cover" /> : null}
              <div className="min-w-0 flex-1">
                <h1 className="break-words font-display text-[28px] font-bold leading-tight tracking-[-0.03em] text-ink sm:text-[34px]">{p.name}</h1>
                <p className="mt-1.5 break-words text-[15px] text-body">{p.tagline}</p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <ProjectVisit slug={p.slug} href={p.website} className={`${btn.primary} max-w-full`}><span className="min-w-0 truncate">Visit {new URL(p.website).hostname.replace(/^www\./, "")}</span><ArrowUpRight size={15} aria-hidden="true" className="shrink-0" /></ProjectVisit>
              {p.repo ? <ProjectVisit slug={p.slug} href={p.repo} className={btn.secondary}><CodeXml size={15} aria-hidden="true" />Source</ProjectVisit> : null}
              {p.x_handle ? <ProjectVisit slug={p.slug} href={`https://x.com/${p.x_handle}`} className={btn.secondary}>@{p.x_handle} on X</ProjectVisit> : null}
            </div>
            <p className="mt-6 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-body">{p.description}</p>
            {token ? (
              <p className="mt-6 text-sm text-body">
                <Link href={`/t/${token.chain}/${token.address}`} className="inline-flex items-center gap-1.5 font-medium text-ink underline underline-offset-2"><Coins size={14} aria-hidden="true" />Its token on {CHAIN_LABELS[token.chain]}</Link>
                <span className="text-muted">, launched here by the same wallet</span>
              </p>
            ) : null}
            <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-5 text-xs text-muted">
              <span className="inline-flex min-w-0 items-center gap-2"><WhoAvatar address={p.owner} size={24} />Listed by <WhoName address={p.owner} className="text-xs" /></span>
              <span>{categoryLabel(p.category)}</span>
              {listed ? <span>Since {listed}</span> : null}
              <ProjectCounts views={p.views} clicks={p.clicks} />
            </div>
          </div>
        </article>
        <p className="mt-4 max-w-3xl text-xs text-muted">The builder wrote this page. A person at openlaunch reviewed the listing; that is not an endorsement or an audit.</p>
      </main>
    </NamesProvider>
  );
}
