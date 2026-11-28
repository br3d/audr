import { useState } from 'react'
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Decimal } from 'decimal.js'
import { fetchEvents, fetchAllowances, fetchPortfolio, fetchWallets } from '../api/client'
import type { OnchainEventType, Allowance, PortfolioResponse, WalletItem } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { errorMessage } from '../api/errorMessage'
import { boolField, enumField, intField, stringField, useHashQueryState } from '../routing'
import EventRow from '../components/EventRow'
import {
  shortenAddress,
  formatQuantity,
  formatIndexedAt,
  etherscanTxUrl,
  etherscanAddressUrl,
} from '../portfolio/events'

const PAGE_SIZE = 50

const EVENT_TYPES: { value: OnchainEventType; label: string }[] = [
  { value: 'transfer_in', label: 'Transfer in' },
  { value: 'transfer_out', label: 'Transfer out' },
]

const EVENTS_SCHEMA = {
  wallet: stringField(''),
  type: enumField<OnchainEventType | ''>(['', 'transfer_in', 'transfer_out'], ''),
  unlimited: boolField(false),
  tab: enumField<'activity' | 'approvals'>(['activity', 'approvals'], 'activity'),
  eventsOffset: intField(0),
  allowancesOffset: intField(0),
}

const shorten = shortenAddress

// raw_amount is an unscaled uint256 decimal string — formatted exactly
// (thousands separators via decimal.js), never coerced through Number().
function formatRawAmount(raw: string): string {
  try {
    return formatQuantity(raw)
  } catch {
    return raw
  }
}

interface TokenInfo {
  symbol: string
  decimals: number | null
}

/**
 * Allowances carry only a token contract. For tokens the owner holds, the
 * portfolio snapshot already knows the symbol and decimals, so the table can
 * say "USDC" and "250 USDC" instead of a contract and a raw integer.
 */
function tokenInfoMap(portfolio: PortfolioResponse | undefined): Map<string, TokenInfo> {
  const m = new Map<string, TokenInfo>()
  if (!portfolio) return m
  const symbols = new Map(portfolio.allocations.map((a) => [a.asset_id, a.symbol]))
  for (const h of portfolio.holdings) {
    if (!h.contract_address) continue
    const symbol = symbols.get(h.asset_id)
    if (symbol) m.set(h.contract_address.toLowerCase(), { symbol, decimals: h.decimals })
  }
  return m
}

// decimal.js defaults to 20 significant digits, which silently rounds a
// 78-digit uint256 — scale with enough precision to stay exact.
const ExactDecimal = Decimal.clone({ precision: 100 })

function scaledAmount(raw: string, token: TokenInfo | undefined): string | null {
  if (!token || token.decimals === null) return null
  try {
    const scaled = new ExactDecimal(raw)
      .div(new ExactDecimal(10).pow(token.decimals))
      .toDecimalPlaces(4, Decimal.ROUND_DOWN)
    return `${formatQuantity(scaled.toFixed())} ${token.symbol}`
  } catch {
    return null
  }
}

function isZeroAmount(raw: string): boolean {
  try {
    return new Decimal(raw).isZero()
  } catch {
    return false
  }
}

function walletLabelMap(wallets: WalletItem[]): Map<string, string> {
  const m = new Map<string, string>()
  for (const w of wallets) {
    m.set(w.id, w.label ?? shorten(w.address))
  }
  return m
}

function Pager({
  offset,
  limit,
  total,
  onPrev,
  onNext,
}: {
  offset: number
  limit: number
  total: number
  onPrev: () => void
  onNext: () => void
}) {
  if (total <= limit && offset === 0) return null
  const from = total === 0 ? 0 : offset + 1
  const to = Math.min(offset + limit, total)
  return (
    <div className="row mt-12" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
      <span className="text-muted">
        {from}–{to} of {total}
      </span>
      <div className="row gap-8">
        <button type="button" className="btn btn-sm btn-secondary" onClick={onPrev} disabled={offset === 0}>
          Previous
        </button>
        <button
          type="button"
          className="btn btn-sm btn-secondary"
          onClick={onNext}
          disabled={offset + limit >= total}
        >
          Next
        </button>
      </div>
    </div>
  )
}

const ALLOWANCE_COLUMNS = 5

/**
 * AUD-975: one compact line per allowance — the headline is "Unlimited",
 * "Revoked" or the amount in token units; the exact raw integer, full
 * addresses and the transaction that set it live in the expandable details.
 */
function AllowanceRow({
  allowance,
  walletLabel,
  token,
}: {
  allowance: Allowance
  walletLabel: string
  token: TokenInfo | undefined
}) {
  const [open, setOpen] = useState(false)
  const revoked = !allowance.is_unlimited && isZeroAmount(allowance.raw_amount)
  const scaled = allowance.is_unlimited ? null : scaledAmount(allowance.raw_amount, token)
  const rawFormatted = formatRawAmount(allowance.raw_amount)
  const detailsId = `allowance-details-${allowance.wallet_id}-${allowance.token_address}-${allowance.spender_address ?? 'self'}`

  let headline: ReactNode
  if (allowance.is_unlimited) {
    headline = (
      <span className="badge badge-danger" role="note" aria-label="Unlimited allowance — security risk">
        Unlimited
      </span>
    )
  } else if (revoked) {
    headline = <span className="text-muted">Revoked (0)</span>
  } else if (scaled) {
    headline = <span className="td-mono">{scaled}</span>
  } else if (allowance.raw_amount.length <= 12) {
    headline = (
      <span className="td-mono">
        {rawFormatted} <span className="text-muted">raw units</span>
      </span>
    )
  } else {
    headline = <span className="text-secondary">Limited · exact amount in details</span>
  }

  return (
    <>
      <tr className={allowance.is_unlimited ? 'row-risk' : undefined}>
        <td className="text-secondary nowrap">{walletLabel}</td>
        <td className="nowrap">
          {token ? (
            <span title={allowance.token_address}>{token.symbol}</span>
          ) : (
            <span className="td-mono" title={allowance.token_address}>
              {shorten(allowance.token_address)}
            </span>
          )}
        </td>
        <td className="td-mono nowrap">
          {allowance.spender_address ? (
            <a
              href={etherscanAddressUrl(allowance.spender_address)}
              target="_blank"
              rel="noopener noreferrer"
              title={allowance.spender_address}
            >
              {shorten(allowance.spender_address)}
            </a>
          ) : (
            <span className="text-muted">self</span>
          )}
        </td>
        <td className="nowrap">{headline}</td>
        <td className="nowrap" style={{ textAlign: 'right' }}>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? 'Hide' : 'Details'}
          </button>
        </td>
      </tr>
      {open && (
        <tr id={detailsId} className="allowance-details-row">
          <td colSpan={ALLOWANCE_COLUMNS}>
            <dl className="allowance-details">
              <dt>Approved amount (exact, raw units)</dt>
              <dd className="td-mono allowance-raw">{rawFormatted}</dd>
              {scaled && (
                <>
                  <dt>In token units</dt>
                  <dd className="td-mono">{scaled}</dd>
                </>
              )}
              <dt>Token contract</dt>
              <dd className="td-mono">
                <a
                  href={etherscanAddressUrl(allowance.token_address)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {allowance.token_address}
                </a>
              </dd>
              <dt>Spender</dt>
              <dd className="td-mono">
                {allowance.spender_address ? (
                  <a
                    href={etherscanAddressUrl(allowance.spender_address)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {allowance.spender_address}
                  </a>
                ) : (
                  'the wallet itself'
                )}
              </dd>
              <dt>Set by transaction</dt>
              <dd className="td-mono">
                <a href={etherscanTxUrl(allowance.tx_hash)} target="_blank" rel="noopener noreferrer">
                  {shorten(allowance.tx_hash)}
                </a>{' '}
                · block {allowance.observed_at_block} · indexed {formatIndexedAt(allowance.indexed_at)}
              </dd>
            </dl>
          </td>
        </tr>
      )}
    </>
  )
}

type EventsTab = 'activity' | 'approvals'

export default function EventsPage() {
  const [
    {
      wallet: walletFilter,
      type: eventTypeFilter,
      unlimited: unlimitedOnly,
      tab,
      eventsOffset,
      allowancesOffset,
    },
    updateQuery,
  ] = useHashQueryState('events', EVENTS_SCHEMA)

  const walletsQuery = useQuery({
    queryKey: queryKeys.walletsForEventsFilter(),
    queryFn: () => fetchWallets(),
  })
  const wallets = walletsQuery.data?.items ?? []
  const labelFor = walletLabelMap(wallets)

  // Only used to name tokens and scale approval amounts — a failure here just
  // falls back to contract addresses and raw units.
  const portfolioQuery = useQuery({
    queryKey: queryKeys.portfolio(),
    queryFn: () => fetchPortfolio(),
  })
  const tokens = tokenInfoMap(portfolioQuery.data)

  const eventsQuery = useQuery({
    queryKey: queryKeys.events({ walletId: walletFilter, eventType: eventTypeFilter, offset: eventsOffset }),
    queryFn: () =>
      fetchEvents({
        walletId: walletFilter || undefined,
        eventType: eventTypeFilter || undefined,
        limit: PAGE_SIZE,
        offset: eventsOffset,
      }),
  })

  const allowancesQuery = useQuery({
    queryKey: queryKeys.allowances({ walletId: walletFilter, unlimitedOnly, offset: allowancesOffset }),
    queryFn: () =>
      fetchAllowances({
        walletId: walletFilter || undefined,
        unlimitedOnly,
        limit: PAGE_SIZE,
        offset: allowancesOffset,
      }),
  })

  function handleWalletFilterChange(value: string) {
    updateQuery({ wallet: value, eventsOffset: 0, allowancesOffset: 0 })
  }

  function handleEventTypeFilterChange(value: OnchainEventType | '') {
    updateQuery({ type: value, eventsOffset: 0 })
  }

  function handleUnlimitedOnlyChange(value: boolean) {
    updateQuery({ unlimited: value, allowancesOffset: 0 })
  }

  function selectTab(next: EventsTab) {
    updateQuery({ tab: next })
  }

  const events = eventsQuery.data?.events ?? []
  const allowances = allowancesQuery.data?.allowances ?? []
  const unlimitedCount = allowances.filter((a) => a.is_unlimited).length
  const eventFiltersActive = walletFilter !== '' || eventTypeFilter !== ''

  const TABS: { id: EventsTab; label: string }[] = [
    { id: 'activity', label: 'Activity' },
    { id: 'approvals', label: 'Token approvals' },
  ]

  return (
    <div>
      <p className="page-subheading">
        Token transfers and token approvals indexed from your tracked addresses.
      </p>

      <div className="toolbar mb-16 events-toolbar">
        <div className="range-tabs" role="tablist" aria-label="Events view">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`events-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`events-panel-${t.id}`}
              className={`range-tab${tab === t.id ? ' active' : ''}`}
              onClick={() => selectTab(t.id)}
            >
              {t.label}
              {t.id === 'approvals' && unlimitedCount > 0 && (
                <span
                  className="badge badge-danger"
                  style={{ marginLeft: 6 }}
                  aria-label={`${unlimitedCount} unlimited approvals on this page`}
                >
                  {unlimitedCount} unlimited
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="form-group" style={{ minWidth: 220 }}>
          <label htmlFor="events-wallet-filter" className="form-label">
            Wallet
          </label>
          <select
            id="events-wallet-filter"
            className="input-folio"
            value={walletFilter}
            onChange={(e) => handleWalletFilterChange(e.target.value)}
          >
            <option value="">All wallets</option>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label ?? w.address}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div
        className="card mb-16"
        role="tabpanel"
        id="events-panel-activity"
        aria-labelledby="events-tab-activity"
        hidden={tab !== 'activity'}
      >
        <div className="card-header">
          <div className="card-title">Activity</div>
        </div>
        <p className="muted-text mb-12">
          Token transfers in and out of your tracked addresses, newest first.
        </p>

        <div className="toolbar mb-12">
          <div className="form-group" style={{ minWidth: 180 }}>
            <label htmlFor="events-type-filter" className="form-label">
              Type
            </label>
            <select
              id="events-type-filter"
              className="input-folio"
              value={eventTypeFilter}
              onChange={(e) => handleEventTypeFilterChange(e.target.value as OnchainEventType | '')}
            >
              <option value="">All types</option>
              {EVENT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* AUD-975: the block always shows exactly one state — loading, error, empty or the list.
            `isPending` (not `isLoading`) so a paused/offline query still reads as loading, never blank. */}
        {eventsQuery.isPending ? (
          <div className="empty-state" aria-busy="true">
            <div className="empty-state-text">Loading activity…</div>
          </div>
        ) : eventsQuery.isError ? (
          <div role="alert" className="alert alert-danger">
            Couldn’t load activity. {errorMessage(eventsQuery.error, 'Please try again.')}{' '}
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => void eventsQuery.refetch()}
            >
              Retry
            </button>
          </div>
        ) : events.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">⚡</div>
            {eventFiltersActive ? (
              <>
                <div className="empty-state-text">No transfers match these filters</div>
                <div className="empty-state-hint">
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() =>
                      updateQuery({ wallet: '', type: '', eventsOffset: 0, allowancesOffset: 0 })
                    }
                  >
                    Clear filters
                  </button>
                </div>
              </>
            ) : wallets.length === 0 && walletsQuery.isSuccess ? (
              <>
                <div className="empty-state-text">No tracked addresses yet</div>
                <div className="empty-state-hint">
                  Add an address on the Wallets page to see its transfers here.
                </div>
              </>
            ) : (
              <>
                <div className="empty-state-text">No transfers yet</div>
                <div className="empty-state-hint">
                  None indexed for your tracked addresses so far. New transfers appear after the next indexer
                  run.
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            <ul className="event-list" role="list" aria-label="On-chain events">
              {events.map((e) => (
                <EventRow
                  key={e.id}
                  event={e}
                  walletLabel={e.wallet_label ?? labelFor.get(e.wallet_id) ?? shorten(e.wallet_id)}
                />
              ))}
            </ul>
            <Pager
              offset={eventsOffset}
              limit={eventsQuery.data.limit}
              total={eventsQuery.data.total}
              onPrev={() => updateQuery({ eventsOffset: Math.max(0, eventsOffset - PAGE_SIZE) })}
              onNext={() => updateQuery({ eventsOffset: eventsOffset + PAGE_SIZE })}
            />
          </>
        )}
      </div>

      <div
        className="card"
        role="tabpanel"
        id="events-panel-approvals"
        aria-labelledby="events-tab-approvals"
        hidden={tab !== 'approvals'}
      >
        <div className="card-header">
          <div className="card-title">Token approvals</div>
        </div>
        {/* AUD-975: say plainly that this is current state, not a log of approval events. */}
        <p className="muted-text mb-12">
          Current state, not a history: one row per token and spender, showing the allowance set by the most
          recent approval we indexed. A newer approval replaces the row, and setting it to zero shows as
          Revoked. Spending through an allowance can lower it without a new approval, so the live figure may
          be smaller.
        </p>

        <div className="toolbar mb-12">
          <label className="toggle-row">
            <input
              type="checkbox"
              className="checkbox-folio"
              checked={unlimitedOnly}
              onChange={(e) => handleUnlimitedOnlyChange(e.target.checked)}
            />
            <span className="toggle-label">Only unlimited approvals</span>
          </label>
        </div>

        {allowancesQuery.isPending ? (
          <div className="empty-state" aria-busy="true">
            <div className="empty-state-text">Loading approvals…</div>
          </div>
        ) : allowancesQuery.isError ? (
          <div role="alert" className="alert alert-danger">
            Couldn’t load approvals. {errorMessage(allowancesQuery.error, 'Please try again.')}{' '}
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => void allowancesQuery.refetch()}
            >
              Retry
            </button>
          </div>
        ) : allowances.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">🛡️</div>
            <div className="empty-state-text">No approvals found</div>
            <div className="empty-state-hint">
              {unlimitedOnly
                ? 'No unlimited approvals matching the current filters.'
                : 'Either nothing matches the current filters, or the indexer has not processed this wallet yet.'}
            </div>
          </div>
        ) : (
          <>
            <div className="table-container">
              <table className="table-folio" aria-label="Token allowances">
                <thead>
                  <tr>
                    <th scope="col">Wallet</th>
                    <th scope="col">Token</th>
                    <th scope="col">Spender</th>
                    <th scope="col">Allowance</th>
                    <th scope="col">
                      <span className="sr-only">Details</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {allowances.map((a) => (
                    <AllowanceRow
                      key={`${a.wallet_id}-${a.token_address}-${a.spender_address}`}
                      allowance={a}
                      walletLabel={labelFor.get(a.wallet_id) ?? shorten(a.wallet_id)}
                      token={tokens.get(a.token_address.toLowerCase())}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <Pager
              offset={allowancesOffset}
              limit={allowancesQuery.data.limit}
              total={allowancesQuery.data.total}
              onPrev={() => updateQuery({ allowancesOffset: Math.max(0, allowancesOffset - PAGE_SIZE) })}
              onNext={() => updateQuery({ allowancesOffset: allowancesOffset + PAGE_SIZE })}
            />
          </>
        )}
      </div>
    </div>
  )
}
