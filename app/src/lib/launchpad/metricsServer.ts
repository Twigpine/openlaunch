import "server-only";
import { chainIdOf, type ChainKey } from "@/lib/chainPublic";
import { maybeDb } from "@/lib/db";
import { ethUsd } from "./ethPrice";
import { getHolderSummary } from "./holdersServer";
import { memo } from "./memo";
import { feeUsd, launchMetrics, type LaunchFeesUsd, type LaunchMetrics } from "./metrics";
import { getLaunch } from "./queries";
import { missingNow } from "./trade-time-usd.ts";

export type { LaunchMetrics };

/**
 * One launch's detail figures, or null when there is no such launch. Memoized for 30 seconds per launch, so the page
 * and /api/launch/metrics read the database once however often a reader reloads or opens a second tab.
 */
export function getLaunchMetrics(chain: ChainKey, token: string): Promise<LaunchMetrics | null> {
  const t = token.toLowerCase();
  return memo(`metrics:${chain}:${t}`, 30_000, () => read(chain, t));
}

async function read(chain: ChainKey, token: string): Promise<LaunchMetrics | null> {
  const db = maybeDb();
  if (!db) return null;
  const usd = await ethUsd();
  const [launch, summary, feeRows] = await Promise.all([
    // the launch read model: quote decimals as the server resolved them and volume in USD at each trade's own hour
    getLaunch(chain, token, usd),
    // the holder figures only: the trust panel's sniper and creator work reads the launch's every swap, and none of it
    // reaches this page
    getHolderSummary(chain, token),
    // the launch's own fee totals: the stored trade-hour USD sums plus the raw quote amounts whose hour had no price,
    // valued at the quote's price now exactly as the site totals do (getLaunchTotals / trade-time-usd.ts)
    db<{ collected_usd: number | null; burned_usd: number | null; collected_unpriced: string | null; burned_unpriced: string | null }[]>`
      SELECT l.fees_collected_usd::float8 AS collected_usd, l.fees_burned_usd::float8 AS burned_usd,
             COALESCE((SELECT sum(f.quote_amount) FROM bb_launch_fee_events f
                        WHERE f.chain_id = l.chain_id AND f.token = l.token AND f.kind = 'collected' AND f.usd IS NULL), 0)::text AS collected_unpriced,
             COALESCE((SELECT sum(f.amount) FROM bb_launch_fee_events f
                        WHERE f.chain_id = l.chain_id AND f.token = l.token AND f.kind = 'burned'
                          AND f.currency = l.quote AND f.usd IS NULL), 0)::text AS burned_unpriced
        FROM bb_launches l WHERE l.chain_id = ${chainIdOf(chain)} AND l.token = ${token}`,
  ]);
  if (!launch || !summary) return null;
  const f = feeRows[0];
  const quoteUsd = launch.quote_usd;
  const decimals = launch.quote_decimals;
  const fees: LaunchFeesUsd = {
    collected_usd: feeUsd(f?.collected_usd, f?.collected_unpriced, decimals, quoteUsd),
    burned_usd: feeUsd(f?.burned_usd, f?.burned_unpriced, decimals, quoteUsd),
    partial: missingNow(f?.collected_unpriced, quoteUsd, launch.quote_priced) || missingNow(f?.burned_unpriced, quoteUsd, launch.quote_priced),
  };
  return launchMetrics(launch, summary, fees);
}
