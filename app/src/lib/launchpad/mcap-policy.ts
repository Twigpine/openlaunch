/** Market-cap browsing policy. Small launches never need volume or holders to appear. */
export const MCAP_HIGH_USD = 10_000_000;
/** A launch that started below this has no meaningful starting price: cents move it by any multiple, to just under any cap. */
export const MCAP_MIN_START_USD = 1;
export const MCAP_SUPPORT_RATIO = 0.001;
export const MCAP_MIN_TRADERS = 3;
export const MCAP_MIN_WALLET_USD = 1;
/** 2: a high current valuation is checked whatever the launch started at (1 also needed a high start), starts below $1 are outliers, and the filter covers every sort in MCAP_FILTER_SORTS. */
export const MCAP_POLICY_VERSION = 2;

/** The sorts the filter applies to: the ones a made-up price can climb. New, Volume, Holders and search keep every launch. */
export const MCAP_FILTER_SORTS = ["live", "mcap", "gainers"] as const;
export function sortUsesMcapFilter(sort: string | null | undefined): boolean {
  return (MCAP_FILTER_SORTS as readonly string[]).includes(sort ?? "");
}

export type McapMode = "filtered" | "all";
/**
 * The public list/live API keeps its unfiltered order unless a caller asks for the filter (`mcap=filtered`), so
 * existing API readers see no change. The site defaults to the filter and always sends its mode explicitly.
 */
export const API_MCAP_DEFAULT: McapMode = "all";
/** Read `mcap=filtered|all`; a missing or unknown value takes `fallback` (the site's default: filtered). */
export function parseMcapMode(raw: unknown, fallback: McapMode = "filtered"): McapMode {
  return raw === "all" || raw === "filtered" ? raw : fallback;
}

export type McapFacts = {
  startFdvQuote: number;
  fdvQuote: number;
  quoteUsd: number | null;
  /** Only measured for a high current valuation; null otherwise. */
  outsideVolumeQuote: number | null;
  outsideTraders: number | null;
};
export type McapClassification = "included" | "limited-outside-trading" | "dust-start" | "unpriced";
/** The note on a row the filter would hide, shown when every valuation is included. */
export const MCAP_NOTES: Partial<Record<McapClassification, string>> = { "limited-outside-trading": "Limited outside trading", "dust-start": "Started below $1" };

/**
 * Classify quote-denominated FDVs using the current quote/USD price and lifetime outside-trading facts.
 * Invalid valuations stay unpriced; a small current valuation never needs trading support. A start below MCAP_MIN_START_USD
 * is an outlier whatever happened since: no amount of trading makes a multiple of nothing mean something.
 *
 * The starting valuation does not excuse a high current one: a pool that opens at next to nothing holds no liquidity to
 * speak of, so a trade of a few cents can carry its price to any figure. Real growth passes easily. Buying a launch from
 * cap A up to cap B takes about sqrt(A × B) of quote, far above 0.1% of B unless A was under a millionth of B.
 */
export function classifyMcap(facts: McapFacts): McapClassification {
  const { startFdvQuote, fdvQuote, quoteUsd, outsideVolumeQuote, outsideTraders } = facts;
  if (quoteUsd === null || !Number.isFinite(quoteUsd) || quoteUsd <= 0 ||
      !Number.isFinite(startFdvQuote) || startFdvQuote <= 0 || !Number.isFinite(fdvQuote) || fdvQuote <= 0 ||
      !Number.isFinite(startFdvQuote * quoteUsd) || !Number.isFinite(fdvQuote * quoteUsd)) return "unpriced";
  if (startFdvQuote * quoteUsd < MCAP_MIN_START_USD) return "dust-start";
  if (fdvQuote * quoteUsd < MCAP_HIGH_USD) return "included";
  return outsideVolumeQuote !== null && Number.isFinite(outsideVolumeQuote) && outsideVolumeQuote >= fdvQuote * MCAP_SUPPORT_RATIO &&
    outsideTraders !== null && outsideTraders >= MCAP_MIN_TRADERS ? "included" : "limited-outside-trading";
}

export const MCAP_FILTER_DESCRIPTION = "Launches that started at a valuation below $1 are hidden. A current valuation of at least $10M needs lifetime outside trading of at least 0.1% of that valuation, from at least 3 wallets trading $1 each. Creator trades and the launch block plus the next 3 blocks are excluded. Valuations use the current quote/USD price. Other small launches remain visible with zero trades.";
