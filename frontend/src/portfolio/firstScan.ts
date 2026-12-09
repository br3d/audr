import type { JobRun } from '../api/client'

/**
 * What an empty dashboard should say (AUD-1004).
 *
 * "No holdings" has three different causes on a fresh install, and the page
 * used to answer all of them with "No wallets tracked yet" — including right
 * after the owner had added one, while its first scan was still running:
 *
 * - `no-wallets`: nothing to scan yet — the owner has to add an address;
 * - `scanning`: a token search, balance read, price fetch or valuation is
 *   queued or running — adding an address starts one, so this is the normal
 *   first-run state and the page should say it will fill in by itself;
 * - `idle`: addresses exist and nothing is running, so the scans genuinely
 *   found nothing (or failed) — point at the Wallets page.
 *
 * `unknown` means a query has not answered yet; callers keep the neutral copy.
 */
export type FirstRunState = 'no-wallets' | 'scanning' | 'idle' | 'unknown'

// `valuation` too: it publishes the snapshot right after `quotes`, and without
// it the copy would flash "idle" between the last price and the first total.
const SCAN_KINDS = new Set<string>(['discovery', 'balances', 'quotes', 'valuation'])

export function isScanInFlight(jobs: readonly JobRun[]): boolean {
  return jobs.some((j) => SCAN_KINDS.has(j.kind) && (j.status === 'pending' || j.status === 'running'))
}

export function firstRunState(
  walletCount: number | undefined,
  jobs: readonly JobRun[] | undefined,
): FirstRunState {
  if (walletCount === undefined) return 'unknown'
  if (walletCount === 0) return 'no-wallets'
  if (jobs === undefined) return 'unknown'
  return isScanInFlight(jobs) ? 'scanning' : 'idle'
}
