import Link from "next/link";
import { notFound } from "next/navigation";
import { Blocks } from "lucide-react";
import NamesProvider from "@/components/profile/NamesProvider";
import ProjectCard from "@/components/projects/ProjectCard";
import SectionIntro from "@/components/sections/SectionIntro";
import shell from "@/components/sections/SectionShell.module.css";
import { btn } from "@/components/ui";
import { namesFor } from "@/lib/profiles/server";
import { PROJECT_CATEGORIES, isProjectCategory } from "@/lib/projects/projects";
import { listProjects } from "@/lib/projects/server";
import { projectsMode } from "@/lib/projects/switch";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  path: "/projects",
  title: "Projects",
  description: "Projects listed by the people building them, each reviewed by a person. No token needed, and listing is free.",
});
export const dynamic = "force-dynamic";

/** The project directory: featured ones first, then the newest. */
export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ category?: string | string[] }> }) {
  if (projectsMode() !== "on") notFound();
  const [{ category }, all] = await Promise.all([searchParams, listProjects()]);
  const picked = isProjectCategory(category) ? category : null;
  const shown = picked ? all.filter((p) => p.category === picked) : all;
  const used = PROJECT_CATEGORIES.filter((c) => all.some((p) => p.category === c.id));
  const owners = [...new Set(shown.map((p) => p.owner))];
  const known = await namesFor(owners).catch(() => null);
  const featured = shown.filter((p) => p.featured);
  const rest = shown.filter((p) => !p.featured);
  const chip = (on: boolean) => `inline-flex min-h-9 items-center rounded-full border px-3.5 text-[13px] font-medium transition-colors motion-reduce:transition-none ${on ? "border-ink bg-ink text-paper" : "border-line bg-card text-body hover:border-line-strong hover:text-ink"}`;
  return (
    <NamesProvider names={known ? Object.fromEntries(owners.map((w) => [w, known[w] ?? null])) : {}}>
      <main className={shell.page}>
        <SectionIntro eyebrow="Directory" icon={<Blocks />} title="Projects" description="Listed by the people building them, and each reviewed by a person. No token needed.">
          <Link href="/projects/submit" className={btn.primary}>List your project</Link>
        </SectionIntro>
        {used.length > 1 ? (
          <nav aria-label="Categories" className="mb-6 flex flex-wrap gap-2">
            <Link href="/projects" aria-current={picked ? undefined : "page"} className={chip(!picked)}>All</Link>
            {used.map((c) => <Link key={c.id} href={`/projects?category=${c.id}`} aria-current={picked === c.id ? "page" : undefined} className={chip(picked === c.id)}>{c.label}</Link>)}
          </nav>
        ) : null}
        {shown.length === 0 ? <p className="rounded-2xl border border-line bg-card px-5 py-10 text-center text-sm text-muted">No projects here yet.</p> : null}
        {featured.length ? <Section id="featured" title="Featured by openlaunch">{featured.map((p) => <ProjectCard key={p.slug} p={p} />)}</Section> : null}
        {rest.length ? <Section id="newest" title="Newest">{rest.map((p) => <ProjectCard key={p.slug} p={p} />)}</Section> : null}
        {shown.length ? <p className="mt-8 text-xs text-muted">Views and clicks never change the order. A listing is not an endorsement.</p> : null}
      </main>
    </NamesProvider>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`projects-${id}`} className="mb-10">
      <h2 id={`projects-${id}`} className="font-display text-xl font-bold tracking-tight text-ink">{title}</h2>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</ul>
    </section>
  );
}
