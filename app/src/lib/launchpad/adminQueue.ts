import { friendlyError } from "@/lib/errors";
import type { PostRow } from "./postsServer";

export type QueueResult = { posts: PostRow[] | null; error: string | null };

/**
 * Read the admin moderation queue for the UI. A JSON error from the server (including its 502 on a database outage)
 * is a message to show; a non-JSON body or a dropped connection is a retryable error. Pure enough to test with a
 * fake fetch, so `void load()` in AdminQueue can no longer become an unhandled rejection.
 */
export async function readReportedQueue(fetchImpl: typeof fetch): Promise<QueueResult> {
  try {
    const res = await fetchImpl("/api/posts/reported", { cache: "no-store" });
    let d: { posts?: PostRow[]; error?: string };
    try {
      d = (await res.json()) as { posts?: PostRow[]; error?: string };
    } catch {
      throw new Error(`moderation queue returned ${res.status}`);
    }
    if (!res.ok) return { posts: null, error: d.error ?? "not allowed" };
    return { posts: d.posts ?? [], error: null };
  } catch (e) {
    return { posts: null, error: friendlyError(e) };
  }
}
