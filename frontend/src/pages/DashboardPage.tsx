import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Decimal } from 'decimal.js'
import {
  fetchPortfolio,
  fetchHistory,
  fetchFirstPriced,
  fetchEvents,
  fetchJobs,
  fetchWallets,
  patchAsset,
} from '../api/client'
import type { AllocationItem, HistoryPeriod, PortfolioQuality, HistoryPoint } from '../api/client'
import type { MainPage } from '../components/Layout'
import { applyExclusionOverrides, pruneSettledOverrides } from '../portfolio/exclusions'
import type { ExcludeOverrides } from '../portfolio/exclusions'
import { queryKeys, invalidatePortfolioGroup } from '../api/queryKeys'
import { errorMessage } from '../api/errorMessage'
import MoneyValue from '../components/MoneyValue'
import { formatQuoteAge } from '../portfolio/quoteAge'
import { firstRunState } from '../portfolio/firstScan'
import AllocationList from '../components/AllocationList'
import AllocationBar from '../components/AllocationBar'
import InFocusPanel from '../components/InFocusPanel'
import MyAssetsNewsPanel from '../components/MyAssetsNewsPanel'
import ScanStatus from '../components/ScanStatus'
import NoticeBadge from '../components/NoticeBadge'
import EventRow from '../components/EventRow'
import { shortenAddress } from '../portfolio/events'
import { useInFocusSignals } from '../portfolio/useInFocusSignals'

// Recharts (+ its d3 tree) is the heaviest dependency in the bundle and this
// is its only consumer, so it's loaded on demand instead of in the main chunk.
const HistoryChart = lazy(() => import('../components/HistoryChart'))

const RECENT_EVENTS_LIMIT = 7
const NO_ALLOCATIONS: AllocationItem[] = []

// AUD-455: the standalone History page was removed, so this switcher carries
// the full set of windows the history API serves (3M and 1Y since AUD-376).
const RANGE_OPTIONS: { value: HistoryPeriod; label: string }[] = [
  { value: '24h', label: '1D' },
  { value: '7d', label: '1W' },
  { value: '30d', label: '1M' },
  { value: '90d', label: '3M' },
  { value: '1y', label: '1Y' },
  { value: 'all', label: 'All' },
]

// AUD-455: moved over from the removed History page — the chart draws gap
// markers and quality shading, but what those mean only reads as an
// explanation in words next to it.
// AUD-686: the explanations now live behind a warning triangle in the card
// header instead of permanent banners above the chart.
function HistoryQualityNotices({ points }: { points: HistoryPoint[] }) {
  const notices: React.ReactNode[] = []

  if (points.some((p) => p.is_gap_marker))
    notices.push(
      <>
        This range contains gaps — periods where balance or price data was not recorded. The chart shows gap
        markers.
      </>,
    )
  if (points.some((p) => p.quality === 'stale'))
    notices.push(
      <>
        Some points are marked <strong>stale</strong> — the underlying data had not been refreshed within the
        normal interval.
      </>,
    )
  if (points.some((p) => p.quality === 'partial' || p.quality === 'gaps'))
    notices.push(
      <>
        Some points are marked <strong>incomplete</strong> — not all holdings had usable balances and prices
        at that snapshot.
      </>,
    )
  if (points.some((p) => !p.is_canonical))
    notices.push(
      <>
        Some points are marked <strong>invalidated</strong> — they were recalculated after a blockchain
        reorganization or a block that failed verification, and their value is no longer considered current.
      </>,
    )

  return <NoticeBadge label="Chart data quality" notices={notices} />
}

function formatHuman(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatShortDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

interface HistoryChange {
  sign: '+' | '-'
  absUsd: string
  pctLabel: string | null
}

// Change from the first to the last priced point in the window — not the
// backend's own delta, since history points can carry a null total_value_usd
// (gaps) that must not be treated as a real zero.
export function computeHistoryChange(entries: HistoryPoint[]): HistoryChange | null {
  const priced = entries
    .filter((e): e is HistoryPoint & { total_value_usd: string } => e.total_value_usd !== null)
    .slice()
    .sort((a, b) => a.snapshotted_at.localeCompare(b.snapshotted_at))

  if (priced.length < 2) return null

  const first = new Decimal(priced[0].total_value_usd)
  const last = new Decimal(priced[priced.length - 1].total_value_usd)
  const diff = last.minus(first)
  const sign = diff.isNegative() ? '-' : '+'
  const absUsd = diff.abs().toFixed(2)
  const pctLabel = first.isZero() ? null : `${sign}${diff.abs().div(first).times(100).toFixed(2)}%`

  return { sign, absUsd, pctLabel }
}

function qualityNotices(quality: PortfolioQuality): string[] {
  const notices: string[] = []

  if (quality.stale_balances) notices.push('Some balance reads are stale.')
  if (quality.stale_prices) notices.push('Some price data is stale.')
  if (quality.incomplete) notices.push('Subtotal shown — not all holdings have usable balances and prices.')
  if (quality.mixed_observation_times) notices.push('Holdings were observed at different times.')
  if (quality.discovery_overdue) notices.push('Token discovery is overdue.')
  if (quality.verification_pending) notices.push('Block verification is pending.')
  if (quality.invalidated) notices.push('Some observations have been invalidated.')
  return notices
}

function QualityNotices({ notices }: { notices: string[] }) {
  if (notices.length === 0) return null

  return (
    <ul role="list" aria-label="Data quality notices" className="notice-list">
      {notices.map((n) => (
        <li key={n} role="note" className="notice-item">
          {n}
        </li>
      ))}
    </ul>
  )
}

interface Props {
  setPage: (page: MainPage) => void
}

export default function DashboardPage({ setPage }: Props) {
  const queryClient = useQueryClient()
  const {
    data: serverData,
    error,
    isLoading,
  } = useQuery({
    queryKey: queryKeys.portfolio(),
    queryFn: () => fetchPortfolio(),
    // An empty portfolio is almost always a first scan in progress (AUD-1004):
    // poll faster so the holdings appear as soon as the snapshot lands.
    refetchInterval: (query) => (query.state.data && query.state.data.holdings.length === 0 ? 5_000 : 30_000),
  })

  // Only asked while the portfolio is empty, to tell "add an address" from
  // "your first scan is running" from "the scan found nothing" (AUD-1004).
  // Sub-keys: WalletsPage/StatusPage keep *infinite* queries under the bare
  // keys, and sharing a cache entry across the two shapes corrupts both. The
  // prefix still matches their invalidations.
  const portfolioEmpty = serverData !== undefined && serverData.holdings.length === 0
  const walletsQuery = useQuery({
    queryKey: [...queryKeys.wallets(), 'first-run'],
    queryFn: () => fetchWallets(),
    enabled: portfolioEmpty,
    refetchInterval: portfolioEmpty ? 10_000 : false,
  })
  const jobsQuery = useQuery({
    queryKey: [...queryKeys.jobs(), 'first-run'],
    queryFn: () => fetchJobs(),
    enabled: portfolioEmpty,
    refetchInterval: portfolioEmpty ? 5_000 : false,
  })
  const emptyState = firstRunState(walletsQuery.data?.items.length, jobsQuery.data?.items)
  const emptyNote =
    emptyState === 'scanning'
      ? 'First scan in progress'
      : emptyState === 'idle'
        ? 'No holdings found yet'
        : emptyState === 'no-wallets'
          ? 'No wallets tracked yet'
          : 'No holdings yet'

  // Exclusion toggles the owner has made but the server has not echoed back
  // yet. Holding them here rather than inside AllocationList is what keeps the
  // Portfolio Value card and the allocation table on one answer (AUD-448):
  // both render from the re-cut payload below, so a click moves the total, the
  // percentages and the share bars in the same frame.
  const [excludeOverrides, setExcludeOverrides] = useState<ExcludeOverrides>({})

  useEffect(() => {
    if (!serverData) return
    setExcludeOverrides((prev) => pruneSettledOverrides(serverData, prev))
  }, [serverData])

  const data = useMemo(
    () => (serverData ? applyExclusionOverrides(serverData, excludeOverrides) : undefined),
    [serverData, excludeOverrides],
  )

  const toggleExcludeMutation = useMutation({
    mutationFn: ({ assetId, excluded }: { assetId: string; excluded: boolean }) =>
      patchAsset(assetId, { excluded }),
    onMutate: ({ assetId, excluded }) => {
      setExcludeOverrides((prev) => ({ ...prev, [assetId]: excluded }))
    },
    onError: (_err, { assetId }) => {
      // Nothing was persisted — drop the override so the row snaps back to the
      // server's answer instead of lying until the next refetch.
      setExcludeOverrides((prev) => {
        const next = { ...prev }
        delete next[assetId]
        return next
      })
    },
    onSuccess: () => {
      // The chart is a separate query and the backend re-cuts its points against
      // the current exclusion set, so this is what redraws the line (AUD-448).
      invalidatePortfolioGroup(queryClient)
    },
  })

  async function handleToggleExclude(assetId: string, excluded: boolean): Promise<void> {
    await toggleExcludeMutation.mutateAsync({ assetId, excluded })
  }

  const [historyPeriod, setHistoryPeriod] = useState<HistoryPeriod>('30d')

  const historyQuery = useQuery({
    queryKey: queryKeys.history(historyPeriod),
    queryFn: () => fetchHistory(historyPeriod),
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  })

  // Annotation only: a failure must never hide the chart itself.
  const firstPricedQuery = useQuery({
    queryKey: queryKeys.firstPriced(historyPeriod),
    queryFn: () => fetchFirstPriced(historyPeriod),
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  })

  const history24hQuery = useQuery({
    queryKey: queryKeys.history('24h'),
    queryFn: () => fetchHistory('24h'),
    refetchInterval: 60_000,
  })

  const recentEventsQuery = useQuery({
    queryKey: queryKeys.eventsRecent(),
    queryFn: () => fetchEvents({ limit: RECENT_EVENTS_LIMIT, offset: 0 }),
    refetchInterval: 60_000,
  })

  // AUD-974: "is there anything that needs me?" is one of the three questions
  // the header answers, so it reads the same signal list as the In focus panel.
  const { signals: focusSignals } = useInFocusSignals(data?.allocations ?? NO_ALLOCATIONS)

  if (isLoading) {
    return <p aria-busy="true">Loading dashboard…</p>
  }

  if (error) {
    return (
      <p role="alert" className="alert alert-danger">
        Failed to load portfolio. {errorMessage(error, 'Please try again.')}
      </p>
    )
  }

  if (!data) return null

  const hasHoldings = data.holdings.length > 0
  const allExcluded = hasHoldings && data.holdings.every((h) => !h.included)
  // Excluded assets are in `allocations` now (AUD-448), so the "Assets With Known Price"
  // count and the news feed have to say `included` explicitly — an asset the
  // owner dropped is not one of their priced holdings and owes them no news.
  const pricedAllocations = data.allocations.filter((a) => a.included && a.value_usd !== null)
  const hasPricedAllocations = pricedAllocations.length > 0
  const isComplete = data.total_usd !== null
  const totalValue = data.total_usd ?? data.priced_subtotal_usd
  const pricedCount = data.holdings.filter((h) => h.value_usd !== null && h.included).length

  const quoteAge = data ? formatQuoteAge(data.valuation_time) : null
  const historyChange = history24hQuery.data ? computeHistoryChange(history24hQuery.data.items) : null

  // AUD-973: the two cards count different things and used to say so only
  // implicitly. A *position* is one asset in one wallet (`holdings`); an
  // *asset* is one token however many wallets hold it (`allocations`).
  const uniqueAssetCount = data.allocations.filter((a) => a.included).length
  const trackedNote =
    data.holdings.length === 0
      ? emptyNote
      : pricedCount === data.holdings.length
        ? `All ${data.holdings.length} with a known price`
        : `${pricedCount} of ${data.holdings.length} with a known price`

  const pricedAssetsNote = `of ${uniqueAssetCount} unique ${uniqueAssetCount === 1 ? 'asset' : 'assets'} · ${
    data.balance_block_time ? `as of ${formatShortDate(data.balance_block_time)}` : 'No balance snapshot yet'
  }`

  const notices = qualityNotices(data.quality)
  const qualityOk = notices.length === 0 && isComplete && pricedCount === data.holdings.length
  const qualitySummary =
    data.holdings.length === 0
      ? emptyNote
      : notices.length > 0
        ? `${notices.length} ${notices.length === 1 ? 'notice' : 'notices'}`
        : qualityOk
          ? 'All prices known'
          : `${pricedCount} of ${data.holdings.length} priced`

  const headerSubtitle = data.balance_block_time
    ? `Balances as of ${formatHuman(data.balance_block_time)}${
        data.balance_observed_at ? ` · read ${formatHuman(data.balance_observed_at)}` : ''
      }`
    : 'No balance snapshot yet'

  const recentEvents = recentEventsQuery.data?.events ?? []

  // AUD-974: the page answers three questions in reading order — what is the
  // portfolio worth (hero), what changed (24h change + chart beside the
  // structure), does anything need me (signal line → In focus). The counters
  // that used to be two equal metric cards are a data-quality disclosure now.
  // On phones (folio.css, max-width 760px) the grids flatten into one column
  // ordered hero → chart → assets → events → structure / In focus / news.
  // AUD-978: on desktop In focus sits under Structure, beside the chart.
  const hasHistoryChart =
    !historyQuery.isLoading &&
    !historyQuery.isError &&
    !!historyQuery.data &&
    historyQuery.data.items.length > 0

  return (
    <div className="dashboard-page">
      <section aria-label="Portfolio total" className="dashboard-hero">
        <div className="dashboard-hero-main">
          <div className="metric-label">Portfolio Value</div>
          {totalValue !== null ? (
            <div className="dashboard-hero-value-row">
              <div className={`dashboard-hero-value${isComplete ? '' : ' dashboard-hero-value-partial'}`}>
                <MoneyValue value={totalValue} emphasizeInteger />
              </div>
              {historyChange && (
                <div
                  className={`metric-change ${
                    historyChange.sign === '+' ? 'metric-change-positive' : 'metric-change-negative'
                  }`}
                >
                  {historyChange.pctLabel && <>{historyChange.pctLabel} · </>}
                  {historyChange.sign}
                  <MoneyValue value={historyChange.absUsd} /> <span className="text-muted">24h</span>
                  {quoteAge && (
                    <span className="text-muted" data-testid="quote-age">
                      {' '}
                      · {quoteAge}
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="dashboard-hero-value metric-unknown">—</div>
              <div className="metric-note">No priced holdings yet</div>
            </>
          )}
          {totalValue !== null && !isComplete && (
            <div className="metric-note text-warning">Subtotal (incomplete)</div>
          )}
          {data.stale_contribution_usd !== null && !new Decimal(data.stale_contribution_usd).isZero() && (
            <div className="metric-note text-warning">
              Includes <MoneyValue value={data.stale_contribution_usd} /> from stale reads
            </div>
          )}

          <div className="dashboard-hero-meta">
            <span className="page-subheading">{headerSubtitle}</span>
            <details className={`data-quality${notices.length > 0 ? ' data-quality-warn' : ''}`}>
              <summary>
                Data quality: <span className="data-quality-state">{qualitySummary}</span>
              </summary>
              <div className="data-quality-body">
                <QualityNotices notices={notices} />
                <dl className="data-quality-stats">
                  <div>
                    <dt title="One asset held in one wallet counts as one position">Wallet positions</dt>
                    <dd>
                      {data.holdings.length} · {trackedNote}
                    </dd>
                  </div>
                  <div>
                    <dt title="Unique tokens across all wallets that have a current USD price">
                      Assets with a known price
                    </dt>
                    <dd>
                      {pricedAllocations.length} {pricedAssetsNote}
                    </dd>
                  </div>
                </dl>
              </div>
            </details>
            {focusSignals.length > 0 && (
              <a href="#in-focus" className="dashboard-hero-attention">
                {focusSignals.length === 1
                  ? '1 signal needs attention'
                  : `${focusSignals.length} signals need attention`}
              </a>
            )}
          </div>
        </div>

        <div className="btn-group dashboard-hero-actions">
          {/* AUD-408: Assets left the sidebar, so the Dashboard owns the only
              always-visible entry point into the token registry. */}
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => setPage('assets')}>
            Manage assets
          </button>
          {/* AUD-974: a filled portfolio doesn't need Add address as its loudest
              button; it is the primary action only while there is nothing yet. */}
          <button
            type="button"
            className={`btn btn-sm ${hasHoldings ? 'btn-secondary' : 'btn-primary'}`}
            onClick={() => setPage('wallets')}
          >
            + Add address
          </button>
        </div>
      </section>

      {allExcluded && (
        <p role="note" className="alert alert-warning mb-16">
          All holdings are excluded from the total.{' '}
          <button type="button" className="link-button" onClick={() => setPage('assets')}>
            Manage exclusions in Assets
          </button>
          .
        </p>
      )}

      {!hasHoldings && (
        <p role="note" className="alert alert-info mb-16" data-testid="empty-portfolio-note">
          {emptyState === 'scanning' ? (
            <>
              First scan in progress — audr is searching your addresses for tokens, reading balances and fetching
              prices. This usually takes a few minutes, and the page fills in by itself.
            </>
          ) : emptyState === 'no-wallets' ? (
            <>
              No holdings yet.{' '}
              <button type="button" className="link-button" onClick={() => setPage('wallets')}>
                Add an address
              </button>{' '}
              to start tracking — the first scan starts on its own.
            </>
          ) : (
            <>
              No holdings found. Check the address on the{' '}
              <button type="button" className="link-button" onClick={() => setPage('wallets')}>
                Wallets page
              </button>{' '}
              and run a token search and a balance refresh there.
            </>
          )}
        </p>
      )}

      {/* Row 1 — what changed: the value chart with the structure beside it,
          and (AUD-978) In focus under the structure, filling the column the
          tall chart leaves empty. */}
      {/* AUD-980: with the chart shown, the right column is pinned to the
          chart's height (folio.css .dashboard-grid--fit) — In focus fills what
          is left and scrolls inside instead of stretching the row. */}
      <div className={hasHistoryChart ? 'dashboard-grid dashboard-grid--fit' : 'dashboard-grid'}>
        <div className="dashboard-left">
          {hasHistoryChart && historyQuery.data && (
            <section aria-label="Portfolio value history" className="card mb-20">
              <div className="card-header">
                <div className="card-title card-title-chart">
                  Portfolio value
                  <HistoryQualityNotices points={historyQuery.data.items} />
                </div>
                <div className="range-switcher" role="group" aria-label="History range">
                  {RANGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className="range-switcher-btn"
                      aria-pressed={historyPeriod === opt.value}
                      onClick={() => setHistoryPeriod(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <Suspense fallback={<div className="chart-loading" aria-busy="true" />}>
                <HistoryChart
                  points={historyQuery.data.items}
                  period={historyPeriod}
                  firstPriced={firstPricedQuery.data?.events}
                />
              </Suspense>
            </section>
          )}
        </div>

        <div className="dashboard-right">
          {hasPricedAllocations && (
            <section aria-label="Allocation summary" className="card mb-20">
              <div className="card-header">
                <div className="card-title">Structure</div>
              </div>
              <AllocationBar items={pricedAllocations} />
            </section>
          )}
          <InFocusPanel allocations={data.allocations} setPage={setPage} />
        </div>
      </div>

      {/* Row 2 — the assets themselves, full width. */}
      {data.allocations.length > 0 ? (
        <section aria-label="Asset allocation" className="card mb-20 dashboard-assets">
          <div className="card-header">
            <div className="card-title">Assets</div>
            <div className="btn-group">
              <ScanStatus runId={null} kind="balances" label="Refresh balances" />
              <ScanStatus runId={null} kind="discovery" label="Discover tokens" />
            </div>
          </div>
          <AllocationList
            items={data.allocations}
            quoteAge={quoteAge}
            onToggleExclude={handleToggleExclude}
          />
        </section>
      ) : (
        hasHoldings && (
          <p role="note" className="alert alert-info mb-16">
            No priced holdings — allocation unavailable. Configure a quote provider in Connections.
          </p>
        )
      )}

      {/* Row 3 — recent events beside the compact news. */}
      <div className="dashboard-bottom">
        <section aria-label="Recent events" className="mb-20 dashboard-events">
          <div className="row-between mb-12">
            <div className="section-heading" style={{ marginBottom: 0 }}>
              Recent Events
            </div>
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => setPage('events')}>
              View all
            </button>
          </div>
          <div className="card">
            {recentEvents.length > 0 ? (
              <ul className="event-list" role="list">
                {recentEvents.map((e) => (
                  <EventRow
                    key={e.id}
                    event={e}
                    walletLabel={e.wallet_label ?? shortenAddress(e.wallet_id)}
                  />
                ))}
              </ul>
            ) : (
              <p role="note" className="muted-text">
                No on-chain events indexed yet.
              </p>
            )}
          </div>
        </section>

        <div className="dashboard-attention">
          <MyAssetsNewsPanel assets={pricedAllocations} setPage={setPage} />
        </div>
      </div>
    </div>
  )
}
