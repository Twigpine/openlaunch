import Link from "next/link";
import { Eye, MousePointerClick } from "lucide-react";
import { WhoName } from "@/components/profile/Who";
import { categoryLabel, countLabel, projectImageUrl, projectPath } from "@/lib/projects/projects";
import type { ProjectPublic } from "@/lib/projects/server";

/** The project's views and the visits it was sent, each shown once there are enough of them to say something. */
export function ProjectCounts({ views, clicks }: { views: number; clicks: number }) {
  const v = countLabel(views, "view");
  const c = countLabel(clicks, "click");
  if (!v && !c) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-3 font-mono text-xs text-muted tnum">
      {v ? <span className="inline-flex items-center gap-1"><Eye size={13} aria-hidden="true" />{v}</span> : null}
      {c ? <span className="inline-flex items-center gap-1"><MousePointerClick size={13} aria-hidden="true" />{c}</span> : null}
    </span>
  );
}

/** One project in the directory. The whole card opens its page; the builder's name is a link of its own above that. */
export default function ProjectCard({ p }: { p: ProjectPublic }) {
  const logo = projectImageUrl(p.logo_key);
  return (
    <li className="relative flex min-w-0 list-none flex-col rounded-2xl border border-line bg-card p-5 shadow-card transition-colors hover:border-line-strong motion-reduce:transition-none">
      <div className="flex items-start gap-3.5">
        {/* eslint-disable-next-line @next/next/no-img-element -- same-origin, already re-encoded to a 512px WebP */}
        {logo ? <img src={logo} alt="" width={52} height={52} loading="lazy" decoding="async" className="size-13 shrink-0 rounded-xl border border-line object-cover" /> : null}
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold text-ink">
            <Link href={projectPath(p.slug)} className="after:absolute after:inset-0 after:rounded-2xl after:content-['']">{p.name}</Link>
          </h3>
          <p className="mt-0.5 text-xs text-muted">{categoryLabel(p.category)}</p>
        </div>
      </div>
      <p className="mt-3 flex-1 break-words text-sm leading-relaxed text-body">{p.tagline}</p>
      <div className="mt-4 flex min-h-5 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs text-muted">
        <span className="relative z-10 inline-flex min-w-0 items-center gap-1">by <WhoName address={p.owner} className="text-xs" /></span>
        <ProjectCounts views={p.views} clicks={p.clicks} />
      </div>
    </li>
  );
}
