import { NextResponse } from "next/server";
import { rateLimited } from "@/lib/launchpad/editServer";
import { clientIp, readJson } from "@/lib/profiles/http";
import { boostBeaconSameOrigin } from "@/lib/launchpad/boost";
import { boostClickAddress } from "@/lib/launchpad/boostAddress";
import { looksLikeBot, visitorHash } from "@/lib/launchpad/presence";
import { parseProjectSeen } from "@/lib/projects/projects";
import { recordProjectSeen } from "@/lib/projects/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST {kind: "view" | "click", slug}: a project page's beacon, with the Boosted lane's guards: no bots, only the
 * site's own pages, one visitor per address (never the user agent, which the caller picks). Always 204: the page never
 * waits on it, and the answer does not say whether it counted.
 */
export async function POST(req: Request) {
  if (looksLikeBot(req.headers.get("user-agent") ?? "")) return new NextResponse(null, { status: 204 });
  if (!boostBeaconSameOrigin(req.headers.get("sec-fetch-site"), req.headers.get("origin"), req.headers.get("host"))) {
    return NextResponse.json({ error: "cross-site" }, { status: 403 });
  }
  const ip = boostClickAddress(clientIp(req));
  if (rateLimited(`project-seen:ip:${ip}`, 60)) return NextResponse.json({ error: "slow down" }, { status: 429 });
  const seen = parseProjectSeen(await readJson(req, 512));
  if (!seen) return NextResponse.json({ error: "bad beacon" }, { status: 400 });
  try {
    await recordProjectSeen(seen, visitorHash(ip, ""));
  } catch (err) {
    console.warn("[projects] beacon failed:", err instanceof Error ? err.message : err);
  }
  return new NextResponse(null, { status: 204 });
}
