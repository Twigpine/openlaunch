import { NextResponse } from "next/server";
import { rateLimited } from "@/lib/launchpad/editServer";
import { SIGNED_BODY_MAX } from "@/lib/http";
import { clientIp, readJson } from "@/lib/profiles/http";
import { myProjects } from "@/lib/projects/server";

export const dynamic = "force-dynamic";

/** POST {wallet, nonce, ts, signature}: the signer's own projects in every state (unpublished ones are private). */
export async function POST(req: Request) {
  if (rateLimited(`projects-mine:ip:${clientIp(req)}`, 10)) return NextResponse.json({ error: "slow down" }, { status: 429 });
  const b = await readJson(req, SIGNED_BODY_MAX);
  if (!b) return NextResponse.json({ error: "bad json" }, { status: 400 });
  const r = await myProjects(b);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r, { headers: { "cache-control": "no-store" } });
}
