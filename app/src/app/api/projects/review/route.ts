import { NextResponse } from "next/server";
import { rateLimited } from "@/lib/launchpad/editServer";
import { SIGNED_BODY_MAX } from "@/lib/http";
import { clientIp, readJson } from "@/lib/profiles/http";
import { requireAdminAction } from "@/lib/admin/session";
import { reviewProject } from "@/lib/projects/server";

export const dynamic = "force-dynamic";

/** POST {decision, slug, rev, reason, wallet, nonce, ts, signature}: an admin decides a project (reviewProject). */
export async function POST(req: Request) {
  if (rateLimited(`projects-review:ip:${clientIp(req)}`, 30)) return NextResponse.json({ error: "slow down" }, { status: 429 });
  const b = await readJson(req, SIGNED_BODY_MAX);
  if (!b) return NextResponse.json({ error: "bad json" }, { status: 400 });
  const a = await requireAdminAction(req, b.wallet);
  if (!a.ok) return NextResponse.json({ error: a.error }, { status: a.status });
  const r = await reviewProject(b);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}
