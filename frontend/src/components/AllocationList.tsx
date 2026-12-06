import { useEffect, useRef, useState } from 'react'
import { Decimal } from 'decimal.js'
import { useQuery } from '@tanstack/react-query'
import { fetchAssets } from '../api/client'
import type { AllocationItem, ReadStatus } from '../api/client'
import AssetEmblem from './AssetEmblem'
import MoneyValue from './MoneyValue'
import QuantityValue from './QuantityValue'
import { IconSearch } from './Icons'
import { queryKeys } from '../api/queryKeys'
import { errorMessage } from '../api/errorMessage'
import { MOBILE_QUERY, useMediaQuery } from './useMediaQuery'

interface Props {
  /**
   * Every asset in the latest snapshot, excluded ones flagged
   * `included: false` — already re-cut against any pending local toggle, so
   * rendering straight from this is what makes a click redraw instantly.
   */
  items: AllocationItem[]
  /** "prices 23 min ago" — shown under the 24h change (AUD-997). */
  quoteAge?: string | null
  /**
   * Persist a toggle. The caller has already applied it locally, so this
   * only has to reach the server; rejecting (throwing) rolls the row back.
   */
  onToggleExclude: (assetId: string, excluded: boolean) => Promise<void>
}

/** Shares at or above this percentage are always considered significant. */
const SIGNIFICANT_SHARE_PCT = 1
/** Always show at least this many rows, even when everything is dust. */
const MIN_VISIBLE = 5
/** Never show more than this many rows collapsed — the rest goes under the spoiler. */
const MAX_VISIBLE = 12
/** Collapsing fewer rows than this is not worth a spoiler; show them inline instead. */
const MIN_COLLAPSED = 3

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(Math.max(value, lo), hi)
}

/**
 * Split the holdings into the ones worth showing up front and the long tail of dust.
 * The split keeps the collapsed view readable: significant shares first, bounded by a
 * floor so a flat portfolio still shows something, and a ceiling so a 200-asset wallet
 * does not flood the card.
 */
export function splitAllocations(items: AllocationItem[]): {
  visible: AllocationItem[]
  hidden: AllocationItem[]
} {
  const sorted = [...items].sort((a, b) => new Decimal(b.percentage).comparedTo(new Decimal(a.percentage)))
  const significant = sorted.filter((i) =>
    new Decimal(i.percentage).greaterThanOrEqualTo(SIGNIFICANT_SHARE_PCT),
  ).length
  const cut = clamp(significant, MIN_VISIBLE, MAX_VISIBLE)

  if (sorted.length - cut < MIN_COLLAPSED) {
    return { visible: sorted, hidden: [] }
  }
  return { visible: sorted.slice(0, cut), hidden: sorted.slice(cut) }
}

/** Unpriced rows carry no USD contribution; the spoiler summary treats them as zero. */
/**
 * The API rounds shares to 2 dp, so a tiny priced holding arrives as "0.00".
 * When its value is positive, that is "under 0.01%", not zero (AUD-993).
 */
export function formatPct(pct: string, valueUsd?: string | null): string {
  const d = new Decimal(pct)
  const positive = d.greaterThan(0) || (valueUsd != null && new Decimal(valueUsd).greaterThan(0))
  return positive && d.lessThan('0.01') ? '<0.01%' : `${pct}%`
}

function sum(items: AllocationItem[], key: 'value_usd' | 'percentage'): string {
  return items
    .reduce((acc, i) => acc.plus(i[key] !== null ? new Decimal(i[key]!) : 0), new Decimal(0))
    .toFixed(2)
}

/**
 * AUD-973: a fresh read is the normal case, so it gets no badge — a green
 * "Current" on every row was noise that buried the rows that need attention.
 * Only the exceptions are marked.
 */
function readBadge(status: ReadStatus) {
  switch (status) {
    case 'ok':
      return null
    case 'stale':
      return <span className="badge badge-stale">Stale</span>
    case 'error':
      return <span className="badge badge-error">Error</span>
    case 'pending':
      return <span className="badge badge-neutral">Pending</span>
  }
}

/** `null` means no current price, or no 24h-ago reference observation in tolerance — a dash, not 0.00% (AUD-527). */
function Change24h({ pct, age }: { pct: string | null; age?: string | null }) {
  if (pct === null) {
    return <span className="allocation-change text-muted">—</span>
  }
  const isUp = !new Decimal(pct).isNegative()
  return (
    <span className={`allocation-change ${isUp ? 'text-success' : 'text-danger'}`}>
      {isUp ? '+' : ''}
      {pct}%
      {age && (
        <span className="text-muted allocation-quote-age" title={age}>
          {' '}
          · {age.replace('prices ', '')}
        </span>
      )}
    </span>
  )
}

function AllocationRow({
  item,
  excluding,
  error,
  onExclude,
  quoteAge,
}: {
  quoteAge?: string | null
  item: AllocationItem
  excluding: boolean
  error: string | null
  onExclude: () => void
}) {
  const isUnpriced = item.value_usd === null

  return (
    <tr>
      <td>
        <div className="allocation-asset-cell">
          <div className="allocation-asset">
            <AssetEmblem symbol={item.symbol} logoUrl={item.logo_url} />
            <div className="allocation-asset-text">
              <span className="allocation-name">{item.name}</span>
              <span className="allocation-asset-sub">
                <span className="allocation-symbol">{item.symbol}</span>
                {item.read_status !== 'ok' && (
                  <span aria-label={`Read status: ${item.read_status}`}>{readBadge(item.read_status)}</span>
                )}
              </span>
            </div>
          </div>
        </div>
      </td>
      <td className="td-mono allocation-price-cell">
        <div className="allocation-price-value">
          {isUnpriced ? <span className="text-muted">unpriced</span> : <MoneyValue value={item.price_usd} />}
        </div>
        <Change24h pct={item.price_change_24h_pct} age={quoteAge} />
      </td>
      <td className="td-mono allocation-balance-cell">
        <div className="allocation-value">
          {isUnpriced ? <span className="text-muted">unpriced</span> : <MoneyValue value={item.value_usd} />}
        </div>
        <div className="allocation-quantity">
          {item.quantity !== null ? (
            <QuantityValue value={item.quantity} symbol={item.symbol} />
          ) : (
            <span className="text-muted">unknown</span>
          )}
        </div>
      </td>
      <td className="allocation-share">
        {isUnpriced ? (
          <span className="text-muted">—</span>
        ) : (
          <span className="allocation-pct" aria-label={`${item.percentage} percent`}>
            {formatPct(item.percentage, item.value_usd)}
          </span>
        )}
      </td>
      {/*
        AUD-535 put Exclude in a headed column at full strength after two
        hidden placements read as a missing feature. AUD-973 moves the action
        itself into a row menu so the table reads as data, but the ⋯ trigger
        stays in that column, always visible — no hover needed, touch included.
      */}
      <td className="allocation-actions-cell">
        <RowActionsMenu symbol={item.symbol} excluding={excluding} onExclude={onExclude} />
        {error !== null && (
          <p role="alert" className="text-danger allocation-row-error">
            {error}
          </p>
        )}
      </td>
    </tr>
  )
}

function RowActionsMenu({
  symbol,
  excluding,
  onExclude,
}: {
  symbol: string
  excluding: boolean
  onExclude: () => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function handlePointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return (
    <div className="row-menu" ref={rootRef}>
      <button
        type="button"
        className="btn btn-sm btn-ghost row-menu-trigger"
        onClick={() => setOpen((o) => !o)}
        disabled={excluding}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Actions for ${symbol}`}
      >
        {excluding ? 'Excluding…' : '⋯'}
      </button>
      {open && (
        <div className="row-menu-dropdown" role="menu">
          <button
            type="button"
            className="row-menu-item"
            role="menuitem"
            aria-label={`Exclude ${symbol}`}
            onClick={() => {
              setOpen(false)
              onExclude()
            }}
          >
            Exclude from total
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * AUD-972: the phone layout of one holding — a compact row with name and
 * quantity on the left, value and 24h change on the right. Tapping it opens
 * the rest (price, share, read status, Exclude) in place, so nothing on the
 * row needs horizontal scrolling at 390 px.
 */
function MobileAllocationRow({
  item,
  excluding,
  error,
  onExclude,
  quoteAge,
}: {
  quoteAge?: string | null
  item: AllocationItem
  excluding: boolean
  error: string | null
  onExclude: () => void
}) {
  const [open, setOpen] = useState(false)
  const isUnpriced = item.value_usd === null
  const detailsId = `allocation-details-${item.asset_id}`

  return (
    <li className={`allocation-mrow${open ? ' allocation-mrow-open' : ''}`}>
      <button
        type="button"
        className="allocation-mrow-main"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen((v) => !v)}
      >
        <AssetEmblem symbol={item.symbol} logoUrl={item.logo_url} />
        <span className="allocation-mrow-left">
          <span className="allocation-name">{item.name}</span>
          <span className="allocation-quantity">
            {item.quantity !== null ? (
              <QuantityValue value={item.quantity} symbol={item.symbol} />
            ) : (
              'unknown'
            )}
          </span>
        </span>
        <span className="allocation-mrow-right">
          <span className="allocation-value">
            {isUnpriced ? (
              <span className="text-muted">unpriced</span>
            ) : (
              <MoneyValue value={item.value_usd} />
            )}
          </span>
          <Change24h pct={item.price_change_24h_pct} age={quoteAge} />
        </span>
      </button>
      {open && (
        <div id={detailsId} className="allocation-mrow-details">
          <dl className="allocation-mrow-facts">
            <div>
              <dt>Price</dt>
              <dd>{isUnpriced ? 'unpriced' : <MoneyValue value={item.price_usd} />}</dd>
            </div>
            <div>
              <dt>Share</dt>
              <dd>{isUnpriced ? '—' : formatPct(item.percentage, item.value_usd)}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd aria-label={`Read status: ${item.read_status}`}>
                {readBadge(item.read_status) ?? <span className="text-muted">Current</span>}
              </dd>
            </div>
          </dl>
          <button
            type="button"
            className="btn btn-sm btn-ghost allocation-exclude-btn"
            onClick={onExclude}
            disabled={excluding}
            aria-label={`Exclude ${item.symbol}`}
          >
            {excluding ? 'Excluding…' : 'Exclude'}
          </button>
          {error !== null && (
            <p role="alert" className="text-danger allocation-row-error">
              {error}
            </p>
          )}
        </div>
      )}
    </li>
  )
}

/**
 * Collapsed strip of currently-excluded assets, with an Include button to undo —
 * the only way back once a row has left the allocation table above.
 *
 * The rows come from the allocations themselves, which carry the excluded
 * assets flagged rather than dropping them (AUD-448); that is what lets Include
 * put a row back with its value already known, instead of blanking the table
 * until a refetch. The `fetchAssets` query is a safety net for an excluded
 * asset the latest snapshot has no line for — one excluded before snapshots
 * started recording excluded holdings, or held in a wallet that has since
 * stopped. Without it such an asset would have no way back at all.
 */
function ExcludedAssetsStrip({
  items,
  onInclude,
}: {
  items: AllocationItem[]
  onInclude: (assetId: string) => Promise<void>
}) {
  const [expanded, setExpanded] = useState(false)
  const [includingIds, setIncludingIds] = useState<Set<string>>(new Set())
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})

  const { data } = useQuery({
    queryKey: queryKeys.assetsExcludedStrip(),
    queryFn: () => fetchAssets({ excluded: true, held: true }),
  })

  const fromAllocations = items.filter((item) => !item.included)
  const known = new Set(fromAllocations.map((item) => item.asset_id))
  const orphans = (data?.items ?? [])
    .filter((asset) => !known.has(asset.id))
    .map((asset) => ({ asset_id: asset.id, symbol: asset.symbol }))
  const excludedAssets = [
    ...fromAllocations.map((item) => ({ asset_id: item.asset_id, symbol: item.symbol })),
    ...orphans,
  ]

  async function handleInclude(assetId: string) {
    setIncludingIds((prev) => new Set(prev).add(assetId))
    setRowErrors((prev) => {
      const next = { ...prev }
      delete next[assetId]
      return next
    })
    try {
      await onInclude(assetId)
    } catch (err) {
      setRowErrors((prev) => ({
        ...prev,
        [assetId]: errorMessage(err, 'Failed to include.'),
      }))
    } finally {
      setIncludingIds((prev) => {
        const next = new Set(prev)
        next.delete(assetId)
        return next
      })
    }
  }

  if (excludedAssets.length === 0) return null

  return (
    <div className="allocation-excluded-strip">
      <button
        type="button"
        className="allocation-spoiler"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <span className="allocation-spoiler-chevron" aria-hidden="true">
          {expanded ? '▾' : '▸'}
        </span>
        <span className="allocation-spoiler-label">Excluded ({excludedAssets.length})</span>
      </button>

      {expanded && (
        <ul className="allocation-excluded-list" role="list" aria-label="Excluded assets">
          {excludedAssets.map((asset) => (
            <li key={asset.asset_id} className="allocation-excluded-row">
              <span className="allocation-excluded-symbol">{asset.symbol}</span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => void handleInclude(asset.asset_id)}
                disabled={includingIds.has(asset.asset_id)}
                aria-label={`Include ${asset.symbol}`}
              >
                Include
              </button>
              {rowErrors[asset.asset_id] !== undefined && (
                <p role="alert" className="text-danger allocation-row-error">
                  {rowErrors[asset.asset_id]}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function AllocationList({ items, onToggleExclude, quoteAge }: Props) {
  const isMobile = useMediaQuery(MOBILE_QUERY)
  const [expanded, setExpanded] = useState(false)
  const [search, setSearch] = useState('')
  const [excludingIds, setExcludingIds] = useState<Set<string>>(new Set())
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})

  async function handleExclude(assetId: string) {
    setExcludingIds((prev) => new Set(prev).add(assetId))
    setRowErrors((prev) => {
      const next = { ...prev }
      delete next[assetId]
      return next
    })
    try {
      await onToggleExclude(assetId, true)
    } catch (err) {
      setRowErrors((prev) => ({
        ...prev,
        [assetId]: errorMessage(err, 'Failed to exclude.'),
      }))
    } finally {
      setExcludingIds((prev) => {
        const next = new Set(prev)
        next.delete(assetId)
        return next
      })
    }
  }

  // The table is the portfolio as it currently counts; excluded assets live in
  // the strip below, which is also where they are put back from.
  const included = items.filter((item) => item.included)

  if (included.length === 0) {
    return (
      <div className="allocation-list">
        <p role="note">No allocation data available.</p>
        <ExcludedAssetsStrip items={items} onInclude={(id) => onToggleExclude(id, false)} />
      </div>
    )
  }

  const filtered = search.trim()
    ? included.filter((i) => i.symbol.toLowerCase().includes(search.trim().toLowerCase()))
    : included

  const { visible, hidden } = splitAllocations(filtered)
  const rows = expanded ? [...visible, ...hidden] : visible

  return (
    <div className="allocation-list">
      <div className="toolbar">
        <div className="search-bar">
          <IconSearch className="search-icon" />
          <input
            type="search"
            className="search-input"
            placeholder="Search by symbol…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Filter allocations"
          />
        </div>
        {/* AUD-973: say what is being counted — this is unique assets, not wallet positions. */}
        <span className="muted-text">
          {filtered.length === included.length
            ? `${included.length} ${included.length === 1 ? 'asset' : 'assets'}`
            : `${filtered.length} of ${included.length} assets`}
        </span>
      </div>

      {isMobile ? (
        <ul className="allocation-mlist" role="list" aria-label="Asset allocation">
          {rows.map((item) => (
            <MobileAllocationRow
              key={item.asset_id}
              item={item}
              excluding={excludingIds.has(item.asset_id)}
              error={rowErrors[item.asset_id] ?? null}
              onExclude={() => void handleExclude(item.asset_id)}
              quoteAge={quoteAge}
            />
          ))}
        </ul>
      ) : (
        <div className="table-container">
          <table className="table-folio" aria-label="Asset allocation">
            <thead>
              <tr>
                <th scope="col">Asset</th>
                <th scope="col">Price / 24h</th>
                {/* AUD-973: the cell holds the USD value over the token amount. */}
                <th scope="col">Value / Amount</th>
                <th scope="col">Allocation</th>
                <th scope="col" className="allocation-actions-col">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => (
                <AllocationRow
                  key={item.asset_id}
                  item={item}
                  excluding={excludingIds.has(item.asset_id)}
                  error={rowErrors[item.asset_id] ?? null}
                  onExclude={() => void handleExclude(item.asset_id)}
                  quoteAge={quoteAge}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hidden.length > 0 && (
        <button
          type="button"
          className="allocation-spoiler"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          <span className="allocation-spoiler-chevron" aria-hidden="true">
            {expanded ? '▾' : '▸'}
          </span>
          <span className="allocation-spoiler-label">
            {expanded ? 'Hide' : 'Show'} {hidden.length} smaller {hidden.length === 1 ? 'asset' : 'assets'}
          </span>
          <span className="allocation-spoiler-meta">
            <MoneyValue value={sum(hidden, 'value_usd')} />
            <span className="allocation-spoiler-pct">
              {formatPct(sum(hidden, 'percentage'), sum(hidden, 'value_usd'))}
            </span>
          </span>
        </button>
      )}

      <ExcludedAssetsStrip items={items} onInclude={(id) => onToggleExclude(id, false)} />
    </div>
  )
}
