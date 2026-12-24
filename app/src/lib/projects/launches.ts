export type Launch = { chain: string; token: string; name: string; symbol: string };
const PAGE = 200; // the list route's own maximum
const MAX_PAGES = 50;

/**
 * Every token a wallet launched, page after page, for the form's token choice. A page that fails ends the reading with
 * what came before it, and `complete: false` so the form can say so. A launch landing meanwhile shifts the pages, so a token seen twice is kept once.
 */
export async function allLaunches(wallet: string, get: (url: string) => Promise<Response> = (url) => fetch(url)): Promise<{ launches: Launch[]; complete: boolean }> {
  const found = new Map<string, Launch>();
  let complete = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    const d = await get(`/api/launch/list?launcher=${wallet}&limit=${PAGE}&offset=${page * PAGE}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ launches: Launch[]; has_more: boolean }>) : null))
      .catch(() => null);
    if (!d) break;
    for (const l of d.launches) found.set(`${l.chain}:${l.token}`, l);
    if (!d.has_more) {
      complete = true;
      break;
    }
  }
  return { launches: [...found.values()], complete };
}
