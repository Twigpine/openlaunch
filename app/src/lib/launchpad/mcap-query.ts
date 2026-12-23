import type { Db } from "../db";
import type postgres from "postgres";
import { MCAP_HIGH_USD, MCAP_MIN_START_USD, MCAP_MIN_TRADERS, MCAP_MIN_WALLET_USD, MCAP_SUPPORT_RATIO, type McapMode } from "./mcap-policy";
import { SNIPER_BLOCKS } from "./holders";

type Fragment = postgres.PendingQuery<postgres.Row[]>;
export type McapColumns = {
  _mcap_fdv_quote: number | null;
  _mcap_start_quote: number | null;
  _mcap_outside_quote: number | null;
  _mcap_traders: number | null;
};

type AssessOpts = { where: Fragment; quoteDecimals: Fragment; quoteUsd: Fragment };

/**
 * The CTEs (`valued`, `priced`, `assessed`) that value every launch in `where` and mark the outliers: classifyMcap in SQL.
 * Outside trading is only read for launches with a high current valuation.
 */
function assessedCtes(db: Db, { where, quoteDecimals: qd, quoteUsd: usd }: AssessOpts): Fragment {
  return db`
    valued AS MATERIALIZED (
      SELECT l.chain_id, l.token, l.launcher, l.block_time, l.block_number,
             l.start_tick - COALESCE(l.tick, l.start_tick) AS gain_ticks,
             ${qd} AS quote_decimals, ${usd} AS quote_usd,
             CASE WHEN l.supply > 0 AND l.start_tick BETWEEN -887272 AND 887272 THEN
               (l.supply::double precision / 1e18) / (power(1.0001, l.start_tick::double precision) * power(10, ${qd} - 18)) END AS _mcap_start_quote,
             CASE WHEN l.supply > 0 THEN
               CASE WHEN l.sqrt_price_x96 > 0 THEN
                 (l.supply::double precision / 1e18) / (power(l.sqrt_price_x96::double precision / 79228162514264337593543950336.0, 2) * power(10, ${qd} - 18))
               WHEN COALESCE(l.tick, l.start_tick) BETWEEN -887272 AND 887272 THEN
                 (l.supply::double precision / 1e18) / (power(1.0001, COALESCE(l.tick, l.start_tick)::double precision) * power(10, ${qd} - 18)) END
             END AS _mcap_fdv_quote
        FROM bb_launches l ${where}
    ), priced AS (
      SELECT v.*, v._mcap_fdv_quote * v.quote_usd AS fdv_usd,
             COALESCE(v._mcap_start_quote > 0 AND v._mcap_fdv_quote * v.quote_usd >= ${MCAP_HIGH_USD}, false) AS high,
             COALESCE(v._mcap_start_quote > 0 AND v._mcap_fdv_quote > 0 AND v._mcap_start_quote * v.quote_usd < ${MCAP_MIN_START_USD}, false) AS dust_start
        FROM valued v
    ), assessed AS (
      SELECT v.*,
             CASE WHEN v.high THEN COALESCE(outside.volume, 0) / power(10, v.quote_decimals) END AS _mcap_outside_quote,
             CASE WHEN v.high THEN COALESCE(outside.traders, 0)::int END AS _mcap_traders,
             v.dust_start OR v.high AND NOT (COALESCE(outside.volume, 0) / power(10, v.quote_decimals) >= v._mcap_fdv_quote * ${MCAP_SUPPORT_RATIO}
               AND COALESCE(outside.traders, 0) >= ${MCAP_MIN_TRADERS}) AS outlier
        FROM priced v
        LEFT JOIN LATERAL (
          SELECT sum(wallet.volume) AS volume,
                 count(*) FILTER (WHERE wallet.volume / power(10, v.quote_decimals) * v.quote_usd >= ${MCAP_MIN_WALLET_USD}) AS traders
            FROM (
              SELECT sum(abs(s.amount0)) AS volume FROM bb_launch_swaps s
               WHERE v.high AND s.chain_id = v.chain_id AND s.token = v.token AND s.trader <> v.launcher
                 AND s.block_number > v.block_number + ${SNIPER_BLOCKS}
               GROUP BY s.trader
            ) wallet
        ) outside ON true
    )`;
}

/** The hydration SELECT with the market-cap facts of CTE `from` added. @throws If it lost its expected prefix, rather than silently omitting them. */
function selectWithFacts(select: string, from: "page" | "assessed"): string {
  if (!select.startsWith("SELECT l.*,")) throw new Error("mcap-query: unexpected SELECT prefix");
  return select.replace("SELECT l.*,", `SELECT l.*, ${from}._mcap_fdv_quote, ${from}._mcap_start_quote, ${from}._mcap_outside_quote, ${from}._mcap_traders,`);
}

/**
 * For the live sort, which ranks on the hydrated columns: the CTEs, and the hydration SELECT over the launches
 * that `mode` keeps. `where` is already applied inside the CTEs.
 */
export function mcapFilteredSource(db: Db, opts: AssessOpts & { mode: McapMode; select: string }): { ctes: Fragment; source: Fragment } {
  return {
    ctes: assessedCtes(db, opts),
    source: db`${db.unsafe(selectWithFacts(opts.select, "assessed"))}
      JOIN assessed ON assessed.chain_id = l.chain_id AND assessed.token = l.token AND (${opts.mode === "all"} OR NOT assessed.outlier)`,
  };
}

/** The market-cap and gainers sorts: assess and order every launch before paging, then hydrate only the page with rolling stats and metadata. */
export function mcapPageQuery(db: Db, opts: AssessOpts & { sort: "mcap" | "gainers"; mode: McapMode; limit: number; offset: number; select: string }) {
  const { mode, limit, offset } = opts;
  const select = selectWithFacts(opts.select, "page");
  const rank = db.unsafe(opts.sort === "gainers" ? "gain_ticks DESC" : "fdv_usd DESC NULLS LAST");
  const pageRank = db.unsafe(opts.sort === "gainers" ? "page.gain_ticks DESC" : "page.fdv_usd DESC NULLS LAST");
  return db`
    WITH ${assessedCtes(db, opts)}, mcap_page AS (
      SELECT * FROM assessed WHERE ${mode === "all"} OR NOT outlier
       ORDER BY ${rank}, block_time DESC, chain_id DESC, block_number DESC, token ASC
       LIMIT ${limit + 1} OFFSET ${offset}
    )
    ${db.unsafe(select)}
    JOIN mcap_page page ON page.chain_id = l.chain_id AND page.token = l.token
    ORDER BY ${pageRank}, page.block_time DESC, page.chain_id DESC, page.block_number DESC, page.token ASC`;
}
