import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/session";
import { clampOffset } from "@/lib/launchpad/paging";
import { REVIEW_PAGE, listForReview } from "@/lib/projects/server";
import { projectsMode } from "@/lib/projects/switch";

export const dynamic = "force-dynamic";

/** GET ?offset=: a page of every project for the admin panel, the ones waiting for a decision first. */
export async function GET(req: Request) {
  const a = await requireAdmin(req);
  if (!a.ok) return NextResponse.json({ error: a.error }, { status: a.status });
  try {
    const page = await listForReview(clampOffset(new URL(req.url).searchParams.get("offset")));
    return NextResponse.json({ mode: projectsMode(), projects: page.projects, has_more: page.hasMore, page_size: REVIEW_PAGE }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    console.error("[projects] queue failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "could not load the queue" }, { status: 502 });
  }
}
