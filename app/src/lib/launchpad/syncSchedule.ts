/**
 * How often each chain is scanned (pure; node --test loads it). Every scan costs several eth_getLogs calls whether or not
 * anything happened, so a chain with no recent launch or trade is scanned less often. A transaction made in the app is
 * applied from its receipt at once (POST /api/launch/sync?tx=), whatever the schedule, and makes its chain active again.
 */
import type { ChainKey } from "../chainKeys.ts";

/** A chain with a launch or trade in the last SYNC_ACTIVE_WINDOW_S, or whose last run failed. */
export const SYNC_ACTIVE_S = 60;
export const SYNC_ACTIVE_WINDOW_S = 30 * 60;
/**
 * A chain without one. Kept below both one eth_getLogs chunk (a second chunk would double the calls the wait saves) and
 * the chain's lag alert (config.ts): Robinhood Chain and Elysium make about ten blocks a second, so they wait less.
 */
export const SYNC_QUIET_S: Record<ChainKey, number> = { base: 300, robinhood: 180, arc: 300, elysium: 180 };
/** Further behind than this after its last run, a chain is catching up: scanned on every tick. */
export const SYNC_BEHIND_BLOCKS = 2000;
export const SYNC_CATCH_UP_S = 20;
/** Taken off every wait. last_run_at is written when a run ends, so without it a tick exactly one wait later just misses. */
export const SYNC_SLACK_S = 10;

/** The waits in seconds, slack taken off, as the claim query compares them with the time since last_run_at. */
export function syncWaits(chain: ChainKey): { catchUp: number; active: number; quiet: number } {
  return { catchUp: SYNC_CATCH_UP_S - SYNC_SLACK_S, active: SYNC_ACTIVE_S - SYNC_SLACK_S, quiet: SYNC_QUIET_S[chain] - SYNC_SLACK_S };
}
