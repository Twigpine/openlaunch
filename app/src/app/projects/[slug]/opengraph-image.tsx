import { ImageResponse } from "next/og";
import { BRAND, BRAND_TLD } from "@/lib/brand";
import { rasterSharp } from "@/lib/launchpad/imageProcess";
import { readImage } from "@/lib/launchpad/imageStore";
import { loadOgFonts } from "@/lib/ogFonts";
import { categoryLabel, projectImageUrl } from "@/lib/projects/projects";
import { getProject } from "@/lib/projects/server";

export const alt = "A project on openlaunch.lol";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const dynamic = "force-dynamic";

/** The logo from our own store as a PNG (satori cannot decode WebP). Nothing is fetched from anywhere else. */
async function logoPng(key: string): Promise<string | null> {
  if (!projectImageUrl(key)) return null;
  try {
    const buf = await readImage(key);
    return buf ? `data:image/png;base64,${(await rasterSharp(buf).resize(240, 240).png().toBuffer()).toString("base64")}` : null;
  } catch {
    return null;
  }
}

/** A project's share card: its logo, name and one-liner. */
export default async function ProjectOg({ params }: { params: Promise<{ slug: string }> }) {
  const [p, fonts] = await Promise.all([params.then(({ slug }) => getProject(slug)).catch(() => null), loadOgFonts()]);
  const logo = p ? await logoPng(p.logo_key) : null;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", background: "#FAFAF8", color: "#0F172A", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 64, fontFamily: "Geist, sans-serif" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 28, fontWeight: 700 }}>
          <span style={{ display: "flex" }}>{BRAND}<span style={{ color: "#0052FF" }}>{BRAND_TLD}</span></span>
          <span style={{ display: "flex", color: "#64748B" }}>{p ? categoryLabel(p.category) : "Projects"}</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 48 }}>
          {logo ? <img src={logo} alt="" width={240} height={240} style={{ width: 240, height: 240, borderRadius: 48, border: "1px solid #E7E5E4" }} /> : null}
          <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
            <span style={{ fontSize: p && p.name.length > 20 ? 56 : 76, fontWeight: 700, letterSpacing: -2, lineHeight: 1.05 }}>{p?.name ?? "Projects on openlaunch"}</span>
            {p ? <span style={{ marginTop: 20, fontSize: 34, lineHeight: 1.35, color: "#475569" }}>{p.tagline}</span> : null}
          </div>
        </div>
        <span style={{ display: "flex", fontSize: 24, color: "#64748B" }}>Listed by its builder</span>
      </div>
    ),
    { ...size, fonts },
  );
}
