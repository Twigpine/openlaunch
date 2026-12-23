import { NextResponse } from "next/server";
import { ethUsd } from "@/lib/launchpad/ethPrice";
import { liveFeed } from "@/lib/launchpad/liveCache";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const usd = await ethUsd();
    return NextResponse.json({ items: await liveFeed(usd) }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    console.error("[launch] feed failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "could not load feed" }, { status: 502 });
  }
}
