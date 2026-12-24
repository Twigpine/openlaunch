import { NextResponse } from "next/server";
import { rateLimited } from "@/lib/launchpad/editServer";
import { clientIp, readJson } from "@/lib/profiles/http";
import { listProjects, projectAction } from "@/lib/projects/server";
import { projectsMode } from "@/lib/projects/switch";

export const dynamic = "force-dynamic";

/** GET: the live projects, as the directory shows them (featured first, then newest). */
export async function GET() {
  if (projectsMode() !== "on") return NextResponse.json({ enabled: false, projects: [] }, { headers: { "cache-control": "no-store" } });
  try {
    return NextResponse.json({ enabled: true, projects: await listProjects() }, { headers: { "cache-control": "no-store" } });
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
