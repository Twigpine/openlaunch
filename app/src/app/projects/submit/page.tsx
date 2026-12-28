import { notFound } from "next/navigation";
import ProjectForm from "@/components/projects/ProjectForm";
import SectionIntro from "@/components/sections/SectionIntro";
import shell from "@/components/sections/SectionShell.module.css";
import { projectsMode } from "@/lib/projects/switch";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** Not for search engines while only invited builders have the link. */
export function generateMetadata() {
  return {
    ...pageMetadata({ path: "/projects/submit", title: "List your project", description: "Put what you are building in the openlaunch project directory. Free, no token needed, and reviewed by a person." }),
    ...(projectsMode() === "on" ? {} : { robots: { index: false, follow: false } }),
  };
}

export default function SubmitProjectPage() {
  const mode = projectsMode();
  if (mode === "off") notFound();
  return (
    <main className={shell.page}>
      <SectionIntro eyebrow="Projects" title="List your project" description="A page for what you are building, with your links and how many people it reached. Free, and no token needed." />
      <div className="max-w-2xl"><ProjectForm open={mode === "on"} /></div>
    </main>
  );
}
