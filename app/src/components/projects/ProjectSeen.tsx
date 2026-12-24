"use client";

import { useEffect, type ReactNode } from "react";

/** One beacon to /api/projects/seen. sendBeacon outlives the navigation a click starts and never holds it up. */
function sendSeen(kind: "view" | "click", slug: string) {
  const data = JSON.stringify({ kind, slug });
  try {
    if (navigator.sendBeacon?.("/api/projects/seen", data)) return;
  } catch {
    // fall through to fetch
  }
  void fetch("/api/projects/seen", { method: "POST", body: data, keepalive: true }).catch(() => {});
}

/** Counts the page view (the server counts one per visitor and day). Renders nothing. */
export function ProjectView({ slug }: { slug: string }) {
  useEffect(() => sendSeen("view", slug), [slug]);
  return null;
}

/** A link out to the project's own site: a plain link, with the click counted on the way. */
export function ProjectVisit({ slug, href, className, children }: { slug: string; href: string; className?: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc" className={className} onClick={() => sendSeen("click", slug)} onAuxClick={(e) => (e.button === 1 ? sendSeen("click", slug) : undefined)}>
      {children}
    </a>
  );
}
