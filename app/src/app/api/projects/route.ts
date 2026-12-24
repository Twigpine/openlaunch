import { NextResponse } from "next/server";
import { rateLimited } from "@/lib/launchpad/editServer";
import { clientIp, readJson } from "@/lib/profiles/http";
import { clampOffset } from "@/lib/launchpad/paging";
import { isProjectCategory } from "@/lib/projects/projects";
import { LIST_PAGE, listProjects, projectAction } from "@/lib/projects/server";
import { projectsMode } from "@/lib/projects/switch";

export const dynamic = "force-dynamic";

/** GET ?category=&offset=: a page of the live projects, as the directory shows them (featured first, then newest). */
export async function GET(req: Request) {
  if (projectsMode() !== "on") return NextResponse.json({ enabled: false, projects: [], has_more: false }, { headers: { "cache-control": "no-store" } });
  try {
    const q = new URL(req.url).searchParams;
    const category = q.get("category");
    const page = await listProjects({ category: isProjectCategory(category) ? category : null, offset: clampOffset(q.get("offset")) });
    return NextResponse.json({ enabled: true, projects: page.projects, has_more: page.hasMore, page_size: LIST_PAGE }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    console.error("[projects] list failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "could not load projects" }, { status: 502 });
  }
}

/** POST {action: submit|edit|remove, slug?, …fields, wallet, nonce, ts, signature}: a builder's signed action. */
export async function POST(req: Request) {
  if (rateLimited(`projects:ip:${clientIp(req)}`, 10)) return NextResponse.json({ error: "slow down" }, { status: 429 });
  // a long description and a smart wallet's signature together pass the usual 8 KB
  const b = await readJson(req, 16_384);
  if (!b) return NextResponse.json({ error: "bad json" }, { status: 400 });
  const r = await projectAction(b);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}
