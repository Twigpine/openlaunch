"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { useTranslations } from "use-intl";
import { ArrowDownWideNarrow, ArrowRight, LayoutGrid, Rows3, Search, SlidersHorizontal, Star, X } from "lucide-react";
import LaunchRow, { LaunchListHeader, type RowHighlight } from "./LaunchRow";
import { usePauseOffscreen } from "./usePauseOffscreen";
import LaunchCard from "./LaunchCard";
import { useLive } from "./LiveProvider";
import WatchButton from "./WatchButton";
import { ChainLogo } from "./ChainLogo";
import WatchlistPanel from "./WatchlistPanel";
import { useWatchlist } from "./useWatchlist";
import { ToggleGroup, ToggleGroupItem } from "@/components/vendor/toggle-group";
import { btn } from "@/components/ui";
import type { LaunchRow as L, LaunchSort, VolumeWindow } from "@/lib/launchpad/queries";
import { CHAIN_SHORT, type ChainKey } from "@/lib/chainPublic";
import { VISIBLE_CHAINS } from "@/lib/launchpad/config";
import { FILTERS, filterOnChain, isAddressQuery, matchesFilter, matchesQuery, normalizeQuery, rankHit, type LaunchFilter } from "@/lib/launchpad/search";
import { launchKey, matchesListSelection, mergeLaunches, refreshInPlace } from "@/lib/launchpad/list-state";
import type { McapMode } from "@/lib/launchpad/mcap-policy";
import { liveChipParts, liveTier } from "@/lib/launchpad/ranking";
import { PAGE_SIZE } from "@/lib/launchpad/paging";
import { Spinner } from "@/components/Skeleton";
import { layoutCookie, type ListLayout } from "@/lib/launchpad/list-layout";
import { startNav } from "@/components/RouteProgress";

// labels are messages: market.list.sorts.<key>
const SORTS = ["live", "new", "mcap", "volume", "gainers", "holders"] as const satisfies readonly LaunchSort[];
const WINDOWS: VolumeWindow[] = ["1h", "24h", "all"];
// null is every chain (market.list.allChains); a chain is its short name
const CHAIN_FILTERS: (ChainKey | null)[] = [null, ...VISIBLE_CHAINS];
const sr = (chunks: ReactNode) => <span className="sr-only">{chunks}</span>;
const num = (chunks: ReactNode) => <span className="font-mono tnum">{chunks}</span>;
const HL_NEW_MS = 60_000;
const HL_TRADE_MS = 2_500;
const REORDER_QUIET_MS = 3_000;
/** When the live order changes, rows and cards glide to their new places instead of jumping. */
const REORDER = { type: "spring", stiffness: 380, damping: 38 } as const;

type Selection = { sort: LaunchSort; window: VolumeWindow; chain: ChainKey | null; filter: LaunchFilter | null; mcap: McapMode };
type SearchResult = { query: string; chain: ChainKey | null; rows: L[]; error?: boolean };
export type ListView = "market" | "watchlist";

/**
 * Shared live data, stable pointer targets, URL-backed filters and scoped async results. `serverNow` is the time the
 * page rendered: the clock starts there, so hydration sees the same tiers, filters and divider as the server's HTML.
 */
export default function LaunchList({ initial, initialHasMore = false, initialSort, initialWindow, initialChain, initialFilter = null, initialMcap = "filtered", initialView = "market", initialLayout = "list", frame = "rounded-2xl border border-line bg-paper", bare = false, hasDb, serverNow }: { initial: L[]; serverNow: number; frame?: string; bare?: boolean; initialHasMore?: boolean; initialSort: LaunchSort; initialWindow: VolumeWindow; initialChain: ChainKey | null; initialFilter?: LaunchFilter | null; initialMcap?: McapMode; initialView?: ListView; initialLayout?: ListLayout; ethUsd?: number | null; hasDb: boolean }) {
  const router = useRouter();
  const t = useTranslations("market.list");
  const { live, setListParams, subscribe } = useLive();
  const [selection, setSelection] = useState<Selection>({ sort: initialSort, window: initialWindow, chain: initialChain, filter: initialFilter, mcap: initialMcap });
  const { sort, window: window_, chain, filter, mcap } = selection;
  const [view, setView] = useState<ListView>(initialView);
  const [layout, setLayout] = useState<ListLayout>(initialLayout);
  // `bare`: the list sits on the page (the full-screen home) instead of in its own box, aligned to the page column
  const pad = bare ? "px-0" : "px-4";
  const reduced = useReducedMotion();
  const watchlist = useWatchlist();
  const selectionRef = useRef(selection);
  const generation = useRef(0);
  const selectionRequest = useRef<AbortController | null>(null);
  const [q, setQ] = useState("");
  const [remote, setRemote] = useState<SearchResult | null>(null);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [loadError, setLoadError] = useState<"refreshFailed" | "moreFailed" | null>(null);
  const [limit, setLimit] = useState(Math.max(PAGE_SIZE, initial.length));
  const limitRef = useRef(limit);
  const [rows, setRows] = useState<L[]>(initial);
  const [hl, setHl] = useState<Map<string, RowHighlight>>(new Map());
  const [now, setNow] = useState(serverNow);
  const [holding, setHolding] = useState(false);
  const previous = useRef(new Map(initial.map((l) => [launchKey(l), l])));
  const pendingOrder = useRef<L[] | null>(null);
  const interaction = useRef({ pointer: false, focus: false, at: 0 });
  const listRef = useRef<HTMLUListElement>(null);
  const section = usePauseOffscreen<HTMLElement>(); // a beacon pulses on every live row: not while the list is far off screen
  const failedLoad = useRef<"view" | "more">("view");

  useEffect(() => {
    // the watchlist reads its own endpoint; the shared poll only carries the market list while it is on screen
    setListParams(view === "market" ? { ...selection, limit } : null);
    return () => setListParams(null);
  }, [selection, limit, view, setListParams]);

  useEffect(() => {
    const clock = setInterval(() => {
      const t = Date.now();
      setNow((current) => Math.floor(t / 5_000) === Math.floor(current / 5_000) ? current : t);
      setHl((cur) => {
        const next = new Map([...cur].filter(([, value]) => value && t - value.at < (value.kind === "new" ? HL_NEW_MS : HL_TRADE_MS)));
        return next.size === cur.size ? cur : next;
      });
      const active = interaction.current;
      if (pendingOrder.current && !active.pointer && !active.focus && t - active.at >= REORDER_QUIET_MS) {
        setRows(pendingOrder.current);
        pendingOrder.current = null;
        setHolding(false);
      }
    }, 1_000);
    return () => { clearInterval(clock); selectionRequest.current?.abort(); };
  }, []);

  useEffect(() => subscribe((snap) => {
    const current = selectionRef.current;
    const incoming = snap.launches;
    if (!incoming || !matchesListSelection({ ...current, limit: limitRef.current }, snap)) return;
    const t = Date.now();
    const changes = new Map<string, RowHighlight>();
    for (const row of incoming) {
      const key = launchKey(row);
      const old = previous.current.get(key);
      if (!old && t - new Date(row.block_time).getTime() < 600_000) changes.set(key, { kind: "new", at: t });
      else if (old && (row.buys > old.buys || row.sells > old.sells)) changes.set(key, { kind: row.sells > old.sells && row.buys === old.buys ? "sell" : "buy", at: t });
    }
    if (changes.size) setHl((cur) => new Map([...cur, ...changes]));
    previous.current = new Map(incoming.map((row) => [launchKey(row), row]));
    if (typeof snap.has_more === "boolean") setHasMore(snap.has_more);
    setUpdating(false);
    setLoadError(null);
    const active = interaction.current;
    if (active.pointer || active.focus || t - active.at < REORDER_QUIET_MS) {
      pendingOrder.current = incoming;
      setRows((cur) => refreshInPlace(cur, incoming));
      setHolding(true);
    } else {
      pendingOrder.current = null;
      setRows(incoming);
      setHolding(false);
    }
  }), [subscribe]);

  /**
   * The URL carries the view as well as the selection, so going back to the page reopens the same tab. On the home page
   * the list already holds the data, so only the address changes (history.replaceState syncs with the Next router):
   * router.replace would re-render the whole page on the server, and a failing render there unmounts the page.
   */
  function syncUrl(next: Selection, v: ListView): URLSearchParams {
    const p = new URLSearchParams();
    if (next.sort !== "live") p.set("sort", next.sort);
    if (next.window !== "all") p.set("window", next.window);
    if (next.chain) p.set("chain", next.chain);
    if (next.filter) p.set("filter", next.filter);
    if (next.mcap === "all") p.set("mcap", "all");
    if (v === "watchlist") p.set("view", "watchlist");
    const href = p.size ? `/?${p}` : "/";
    if (window.location.pathname === "/") window.history.replaceState(null, "", href);
    else router.replace(href, { scroll: false }); // a chain page hands over to the home page
    return p;
  }

  /** Apply a selection, clear the held order and pagination, persist the URL, and request its first page. */
  function pick(s: LaunchSort, w: VolumeWindow = window_, c: ChainKey | null = chain, f: LaunchFilter | null = filter, v: ListView = view, m: McapMode = mcap) {
    const next = { sort: s, window: w, chain: c, filter: f, mcap: m };
    if (JSON.stringify(next) === JSON.stringify(selectionRef.current)) {
      if (v !== view) { setView(v); syncUrl(next, v); }
      return;
    }
    setView(v);
    selectionRef.current = next;
    pendingOrder.current = null;
    setHolding(false);
    setSelection(next);
    limitRef.current = PAGE_SIZE;
    setLimit(PAGE_SIZE);
    setLoadingMore(false);
    syncUrl(next, v);
    loadSelection(next);
  }

  /** Fetches the first page of a selection. A failure leaves the rows on screen and offers a retry; it never throws into render. */
  function loadSelection(next: Selection) {
    const version = ++generation.current;
    selectionRequest.current?.abort();
    const controller = new AbortController();
    selectionRequest.current = controller;
    setUpdating(true);
    setLoadError(null);
    const request = new URLSearchParams({ sort: next.sort, window: next.window, limit: String(PAGE_SIZE) }); // the API defaults the sort to "new": the request must always carry it
    request.set("mcap", next.mcap);
    if (next.chain) request.set("chain", next.chain);
    if (next.filter) request.set("filter", next.filter);
    void fetch(`/api/launch/list?${request}`, { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("List unavailable");
        const data = await res.json() as { launches: L[]; has_more: boolean } & Parameters<typeof matchesListSelection>[1];
        if (controller.signal.aborted || generation.current !== version) return;
        if (!matchesListSelection({ ...next, limit: PAGE_SIZE }, data)) throw new Error("List selection changed");
        previous.current = new Map(data.launches.map((row) => [launchKey(row), row]));
        pendingOrder.current = null;
        setRows(data.launches);
        setHasMore(data.has_more);
        setHl(new Map());
      })
      .catch(() => { if (!controller.signal.aborted && generation.current === version) { failedLoad.current = "view"; setLoadError("refreshFailed"); } })
      .finally(() => { if (generation.current === version) setUpdating(false); });
  }

  const nq = normalizeQuery(q);
  useEffect(() => {
    if (!nq) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/launch/search?q=${encodeURIComponent(nq)}${chain ? `&chain=${chain}` : ""}`, { cache: "no-store", signal: controller.signal });
        if (!res.ok) throw new Error("Search unavailable");
        const data = await res.json() as { launches: L[] };
        if (controller.signal.aborted) return;
        if (isAddressQuery(nq) && data.launches.length === 1) {
          startNav();
          router.push(`/t/${data.launches[0].chain}/${data.launches[0].token}`);
        }
        setRemote({ query: nq, chain, rows: data.launches });
      } catch {
        if (!controller.signal.aborted) setRemote({ query: nq, chain, rows: [], error: true });
      }
    }, 300);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [nq, chain, router]);

  /** Append the next page only if its selection still matches, then expand the live refresh limit. */
  async function loadMore() {
    if (loadingMore || updating) return;
    selectionRequest.current?.abort();
    const version = generation.current;
    setLoadingMore(true);
    setLoadError(null);
    try {
      const p = new URLSearchParams({ sort, window: window_, limit: String(PAGE_SIZE), offset: String(rows.length) });
      p.set("mcap", mcap);
      if (chain) p.set("chain", chain);
      if (filter) p.set("filter", filter);
      const res = await fetch(`/api/launch/list?${p}`, { cache: "no-store" });
      if (!res.ok) throw new Error("List unavailable");
      const data = await res.json() as { launches: L[]; has_more: boolean } & Parameters<typeof matchesListSelection>[1];
      if (generation.current !== version) return;
      if (!matchesListSelection({ ...selectionRef.current, limit: PAGE_SIZE }, data)) throw new Error("List selection changed");
      const merged = mergeLaunches(rows, data.launches);
      for (const row of data.launches) previous.current.set(launchKey(row), row);
      pendingOrder.current = null;
      setRows((cur) => mergeLaunches(cur, data.launches));
      setHasMore(data.has_more);
      limitRef.current = Math.min(200, merged.length);
      setLimit(limitRef.current);
    } catch {
      if (generation.current === version) { failedLoad.current = "more"; setLoadError("moreFailed"); }
    } finally {
      if (generation.current === version) setLoadingMore(false);
    }
  }

  /** Rows or cards; remembered in a cookie so the next visit renders the same layout from the server. */
  function chooseLayout(next: ListLayout) {
    setLayout(next);
    document.cookie = layoutCookie(next);
  }

  const searchResult = remote?.query === nq && remote.chain === chain ? remote : null;
  const searching = Boolean(nq && !searchResult);
  const candidates = nq ? mergeLaunches(rows, searchResult?.rows ?? []) : rows;
  const shown = candidates.filter((row) => (!chain || row.chain === chain) && matchesFilter(row, filter, now) && (!nq || matchesQuery(row, nq)));
  if (nq) shown.sort((a, b) => rankHit(a, nq) - rankHit(b, nq));
  const showWindow = sort === "volume";
  /** Clear search and filters, returning to the default active market view with valuation filtering enabled. */
  const reset = () => { setQ(""); pick("live", "all", null, null, "market", "filtered"); };
  const ranked = sort === "live" && !nq; // tiers, chips and the quiet divider apply to the live view only
  const firstQuiet = ranked ? shown.findIndex((row) => liveTier(row, now) === "quiet") : -1; // one divider, where the database's order enters the quiet tier
  // a quick filter's words are messages; a quote filter's label is its ticker (lib/launchpad/search.ts), which stays as it is
  const filterLabel = (f: (typeof FILTERS)[number]) => (f.key === "fee0" || f.key === "burn" || f.key === "today" ? t(`filters.${f.key}.label`) : f.label);

  return (
    <section ref={section} id="launches" aria-labelledby="launches-heading" className={`min-w-0 scroll-mt-24 ${bare ? "" : `overflow-hidden ${frame}`}`}>
      <div className={`space-y-4 ${pad} ${bare ? "pt-2" : "pt-5"}`}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 id="launches-heading" className={`font-semibold tracking-tight text-ink ${bare ? "text-xl" : "text-base"}`}>{t("heading")}</h2>
              <span className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[11px] text-muted tnum" title={t("total")}>{live.totals.launches}</span>
            </div>
            <p className="mt-1 text-xs text-muted">{view === "watchlist" ? t("introWatchlist") : nq ? t("introSearch") : sort === "mcap" && mcap === "filtered" ? t("introFiltered") : sort === "live" ? t("introLive") : t("introAll")}</p>
          </div>
          <div className={`relative w-full sm:w-64 ${view === "watchlist" ? "hidden" : ""}`}>
            <label htmlFor="launch-search" className="sr-only">{t("search")}</label>
            <Search aria-hidden="true" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input id="launch-search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setQ(""); }} placeholder={t("placeholder")} className="h-11 w-full rounded-xl border border-line-strong bg-card pl-9 pr-11 text-[13px] text-ink placeholder:text-muted focus:border-brand" autoComplete="off" spellCheck={false} />
            {q ? <button type="button" onClick={() => { setQ(""); document.getElementById("launch-search")?.focus(); }} aria-label={t("clear")} className="absolute right-0 top-0 grid h-11 w-11 place-items-center rounded-xl text-muted hover:text-ink"><X size={15} aria-hidden="true" /></button> : null}
          </div>
        </div>
        <div className={`overflow-x-auto bb-scroll ${bare ? "" : "-mx-4 px-4"}`}>
          <ToggleGroup aria-label={t("sortLabel")} variant="underline" value={[view === "watchlist" ? "watchlist" : sort]} onValueChange={(values) => { const next = values[0]; if (!next) return; if (next === "watchlist") pick(sort, window_, chain, filter, "watchlist"); else pick(next as LaunchSort, window_, chain, filter, "market"); }} className="min-w-max gap-5">
            {SORTS.map((s) => <ToggleGroupItem key={s} value={s} thumbClassName="inset-x-0" className="min-h-11 rounded-none px-0">{s === "new" ? <ArrowDownWideNarrow size={13} aria-hidden="true" /> : null}{t(`sorts.${s}`)}</ToggleGroupItem>)}
            <ToggleGroupItem value="watchlist" thumbClassName="inset-x-0" className="min-h-11 rounded-none px-0">
              <Star size={13} aria-hidden="true" fill={view === "watchlist" ? "currentColor" : "none"} />{t("watchlist")}
              {watchlist.ready && watchlist.entries.length ? <span className="font-mono text-[11px] text-muted tnum">{t.rich("saved", { count: watchlist.entries.length, sr })}</span> : null}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>
      <div className={`space-y-3 border-t border-line py-3 ${pad}`}>
        {sort === "mcap" && view === "market" && !nq ? <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-xs text-body">
            <input type="checkbox" checked={mcap === "all"} onChange={(e) => pick(sort, window_, chain, filter, view, e.target.checked ? "all" : "filtered")} className="size-4 accent-brand" aria-describedby="mcap-filter-description" />
            {t("includeAllValuations")}
          </label>
          <details className="text-xs text-muted"><summary className="cursor-pointer py-2">{t("howMcapWorks")}</summary><p id="mcap-filter-description" className="max-w-2xl pb-2 leading-relaxed">{t("mcapDescription")} {t("fdvDefinition")}</p></details>
        </div> : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ToggleGroup aria-label={t("chain")} value={[chain ?? "all"]} onValueChange={(values) => { const value = values[0]; if (!value) return; const c = value === "all" ? null : (value as ChainKey); const keep = !filter || FILTERS.some((f) => f.key === filter && filterOnChain(f, c)); pick(sort, window_, c, keep ? filter : null); }}>
            {CHAIN_FILTERS.map((c) => { const label = c ? CHAIN_SHORT[c] : t("allChains"); return <ToggleGroupItem key={c ?? "all"} value={c ?? "all"} title={label}>{c ? <ChainLogo chain={c} size={16} /> : null}<span className={c ? "max-sm:sr-only" : undefined}>{label}</span></ToggleGroupItem>; })}
          </ToggleGroup>
          <div className="flex flex-wrap items-center gap-2">
            {showWindow && view === "market" ? <ToggleGroup aria-label={t("window")} value={[window_]} onValueChange={(values) => { if (values[0]) pick(sort, values[0] as VolumeWindow); }}>
              {WINDOWS.map((w) => <ToggleGroupItem key={w} value={w} className="px-2.5 font-mono tnum">{w === "all" ? t("allTime") : w}</ToggleGroupItem>)}
            </ToggleGroup> : null}
            {view === "market" ? <ToggleGroup aria-label={t("layout")} value={[layout]} onValueChange={(values) => { const next = values[0]; if (next === "list" || next === "cards") chooseLayout(next); }}>
              <ToggleGroupItem value="list" aria-label={t("rowsLabel")} title={t("rows")} className="px-2.5"><Rows3 size={14} aria-hidden="true" /><span className="hidden sm:inline">{t("rows")}</span></ToggleGroupItem>
              <ToggleGroupItem value="cards" aria-label={t("cardsLabel")} title={t("cards")} className="px-2.5"><LayoutGrid size={14} aria-hidden="true" /><span className="hidden sm:inline">{t("cards")}</span></ToggleGroupItem>
            </ToggleGroup> : null}
          </div>
        </div>
        <div className={`flex items-start gap-2 ${view === "watchlist" ? "hidden" : ""}`}>
          <SlidersHorizontal aria-hidden="true" size={13} className="mt-3.5 shrink-0 text-muted" />
          <ToggleGroup aria-label={t("filter")} value={filter ? [filter] : []} onValueChange={(values) => pick(sort, window_, chain, (values[0] as LaunchFilter | undefined) ?? null)} variant="chips" className="min-w-0 overflow-x-auto bb-scroll">
            {FILTERS.filter((f) => filterOnChain(f, chain)).map((f) => <ToggleGroupItem key={f.key} value={f.key} title={t(`filters.${f.key}.title`)} className="min-h-10 px-2.5 text-[11px]">{filterLabel(f)}</ToggleGroupItem>)}
          </ToggleGroup>
        </div>
      </div>
      {view === "watchlist" ? <WatchlistPanel chain={chain} onBrowse={() => pick(sort, window_, chain, filter, "market")} /> : <>
      <div role="status" className={`flex min-h-9 items-center justify-between gap-2 border-t border-line text-[11px] text-muted ${pad}`}>
        <span className="inline-flex items-center gap-2">{updating || searching ? <><Spinner size={11} />{searching ? t("searching") : t("updating")}</> : nq ? t.rich("matches", { count: shown.length, num }) : chain ? t.rich("shownOn", { count: shown.length, chain: CHAIN_SHORT[chain], num }) : t.rich("shownAll", { count: shown.length, num })}</span>
        <span className="shrink-0">{holding ? t("held") : t("cadence")}</span>
      </div>
      {layout === "list" ? <LaunchListHeader window={showWindow ? window_ : "all"} /> : null}
      <ul ref={listRef} aria-label={t("label")} aria-busy={updating} className={layout === "cards" ? `grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-4 border-t border-line pt-4 ${pad}` : undefined} onPointerEnter={(e) => { if (e.pointerType === "mouse") interaction.current.pointer = true; }} onPointerLeave={() => { interaction.current.pointer = false; interaction.current.at = Date.now(); }} onPointerDown={() => { interaction.current.at = Date.now(); }} onFocusCapture={() => { interaction.current.focus = true; }} onBlurCapture={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { interaction.current.focus = false; interaction.current.at = Date.now(); } }}>
        {shown.map((l, i) => {
          const key = launchKey(l);
          const chip = ranked ? liveChipParts(l, now) : null;
          const rank = !nq && sort !== "new" && (!chip || chip.tier === "live") ? i + 1 : undefined;
          const flash = hl.get(key) ?? null;
          // keyed by layout too: switching layouts redraws the list instead of flying every token across the page
          return <Fragment key={`${layout}:${key}`}>
            {i === firstQuiet ? <li className={layout === "cards" ? "col-span-full pt-2 text-[11px] text-muted" : "border-b border-line bg-card px-4 py-2 text-[11px] text-muted"}>{t.rich("quiet", { strong: (chunks) => <span className="font-medium text-body">{chunks}</span> })}</li> : null}
            {layout === "cards" ? (
              <motion.li layout={reduced ? false : "position"} transition={REORDER} data-token={key} className={`relative rounded-2xl ${flash ? `bb-card-${flash.kind}` : ""}`}>
                <LaunchCard l={l} rank={rank} hl={flash} now={now} pop={Boolean(flash && flash.kind !== "new")} chip={chip} />
                {/* outside the card's link: saving never navigates */}
                <div className="absolute right-2 top-2 z-20"><WatchButton overlay token={{ chain: l.chain, token: l.token, name: l.name, symbol: l.symbol }} /></div>
              </motion.li>
            ) : (
              <motion.li layout={reduced ? false : "position"} transition={REORDER} data-token={key} className="relative">
                <LaunchRow l={l} rank={rank} window={showWindow ? window_ : "all"} hl={flash} now={now} pop={Boolean(flash && flash.kind !== "new")} chip={chip} />
                {/* outside the row's link: saving never navigates */}
                <div className="absolute right-1 top-2 md:top-1/2 md:-translate-y-1/2"><WatchButton token={{ chain: l.chain, token: l.token, name: l.name, symbol: l.symbol }} /></div>
              </motion.li>
            )}
          </Fragment>;
        })}
        {shown.length === 0 ? <li className="col-span-full space-y-3 border-t border-line px-5 py-12 text-center">
          <Search size={20} aria-hidden="true" className="mx-auto text-muted" />
          <p className="text-sm font-semibold text-ink">{updating || searching ? t("finding") : nq || filter || chain ? t("noMatches") : t("firstLaunch")}</p>
          <p className="mx-auto max-w-xs text-pretty text-xs leading-relaxed text-muted">{!hasDb ? t("noDatabase") : nq || filter || chain ? t("tryDifferent") : t("willAppear")}</p>
          {nq || filter || chain ? <button type="button" onClick={reset} className={btn.secondarySm}>{t("clearAll")}</button> : <Link href="/launch" className={btn.secondarySm}>{t("launchFirst")} <ArrowRight size={13} aria-hidden="true" /></Link>}
        </li> : null}
      </ul>
      {loadError || searchResult?.error ? <p role="alert" className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-xs text-warm-ink ${pad}`}>
        {t(loadError ?? "searchFailed")}
        {loadError ? <button type="button" onClick={() => void (failedLoad.current === "more" ? loadMore() : loadSelection(selectionRef.current))} disabled={loadingMore || updating} className="font-medium underline underline-offset-2 hover:text-ink disabled:opacity-60">{t("tryAgain")}</button> : null}
      </p> : null}
      <div className={`flex min-h-14 items-center justify-center py-3 ${pad}`}>
        {!nq && hasMore && rows.length < 200 ? <button type="button" onClick={() => void loadMore()} disabled={loadingMore || updating} className={btn.secondarySm}>{loadingMore ? <><Spinner size={13} /> {t("loading")}</> : <>{t("loadMore")} <ArrowRight size={13} aria-hidden="true" /></>}</button> : <p className="text-center text-[11px] text-muted">{nq ? t("olderIncluded") : rows.length >= 200 && hasMore ? t("capped", { count: 200 }) : shown.length ? t("caughtUp") : t("pitch")}</p>}
      </div>
      </>}
    </section>
  );
}
