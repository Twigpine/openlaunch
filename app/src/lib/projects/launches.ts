export type Launch = { chain: string; token: string; name: string; symbol: string };
/** What was read so far; `next` is the page to go on with, null once the wallet's last page is in. */
export type LaunchesRead = { launches: Launch[]; next: number | null };
const PAGE = 200; // the list route's own maximum
const PAGES_AT_ONCE = 50;

/**
 * Every token a wallet launched, page after page, for the form's token choice. It stops at a page that fails, or after
 * 50 pages, and handing its answer back as `sofar` goes on from there with nothing read twice. A launch landing
 * meanwhile shifts the pages, so a token seen twice is kept once.
 */
export async function allLaunches(wallet: string, sofar: LaunchesRead = { launches: [], next: 0 }, get: (url: string) => Promise<Response> = (url) => fetch(url)): Promise<LaunchesRead> {
  const found = new Map(sofar.launches.map((l) => [`${l.chain}:${l.token}`, l]));
  let next = sofar.next;
  for (let n = 0; next !== null && n < PAGES_AT_ONCE; n++) {
    const d = await get(`/api/launch/list?launcher=${wallet}&limit=${PAGE}&offset=${next * PAGE}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ launches: Launch[]; has_more: boolean }>) : null))
      .catch(() => null);
    if (!d) break;
    for (const l of d.launches) found.set(`${l.chain}:${l.token}`, l);
    next = d.has_more ? next + 1 : null;
  }
  return { launches: [...found.values()], next };
}
