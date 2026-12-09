import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { AllocationItem, Holding, PortfolioResponse, HistoryPoint, HistoryResponse } from '../api/client'

vi.mock('../api/client', async () => {
  const { MockApiError } = await import('./mockApiError')
  return {
    fetchPortfolio: vi.fn(),
    fetchHistory: vi.fn(),
    fetchEvents: vi.fn(),
    fetchAssets: vi.fn(),
    fetchWallets: vi.fn(),
    fetchJobs: vi.fn(),
    patchAsset: vi.fn(),
    fetchAlerts: vi.fn(),
    fetchAllowances: vi.fn(),
    fetchAssetNews: vi.fn(),
    markAlertRead: vi.fn(),
    ApiError: MockApiError,
  }
})

vi.mock('../components/HistoryChart', () => ({
  default: () => null,
}))

// The compact news / In focus panels have their own suite (InFocusPanel.test,
// MyAssetsNewsPanel.test); here they are stubbed so these cases stay about layout.
vi.mock('../components/MyAssetsNewsPanel', () => ({
  default: ({ assets }: { assets: { asset_id: string }[] }) =>
    React.createElement('section', { 'aria-label': 'My assets news' }, `${assets.length} assets`),
}))
vi.mock('../components/InFocusPanel', () => ({
  default: () => React.createElement('section', { 'aria-label': 'In focus' }),
}))

import DashboardPage from '../pages/DashboardPage'
import {
  fetchPortfolio,
  fetchHistory,
  fetchEvents,
  fetchAssets,
  fetchJobs,
  fetchWallets,
  patchAsset,
} from '../api/client'
import type { JobRun, WalletItem } from '../api/client'

const mockPatchAsset = vi.mocked(patchAsset)
const mockFetchPortfolio = vi.mocked(fetchPortfolio)
const mockFetchHistory = vi.mocked(fetchHistory)
const mockFetchEvents = vi.mocked(fetchEvents)
const mockFetchAssets = vi.mocked(fetchAssets)
const mockFetchWallets = vi.mocked(fetchWallets)
const mockFetchJobs = vi.mocked(fetchJobs)

function walletsResponse(count: number) {
  return {
    items: Array.from({ length: count }, (_, i) => ({ id: `w${i}` }) as WalletItem),
    next_cursor: null,
    request_id: 'req-1',
    generated_at: '2026-01-01T00:00:00Z',
  }
}

function jobsResponse(items: Partial<JobRun>[]) {
  return {
    items: items as JobRun[],
    next_cursor: null,
    request_id: 'req-1',
    generated_at: '2026-01-01T00:00:00Z',
  }
}

const EMPTY_ASSETS = {
  items: [],
  next_cursor: null,
  excluded_count: 0,
  request_id: 'req-1',
  generated_at: '2026-01-01T00:00:00Z',
}

function makeQuality(overrides: Partial<PortfolioResponse['quality']> = {}): PortfolioResponse['quality'] {
  return {
    incomplete: false,
    stale_balances: false,
    stale_prices: false,
    mixed_observation_times: false,
    discovery_overdue: false,
    verification_pending: false,
    invalidated: false,
    ...overrides,
  }
}

function makeHolding(overrides: Partial<Holding> = {}): Holding {
  return {
    wallet_id: 'w1',
    asset_id: 'eth',
    contract_address: null,
    is_native: true,
    raw_balance: '1000000000000000000',
    decimals: 18,
    quantity: '1.0',
    price_usd: '2000.00',
    value_usd: '2000.00',
    included: true,
    metadata_source: 'chain',
    read_status: 'ok',
    block_time: null,
    observed_at: null,
    last_success_at: null,
    ...overrides,
  }
}

function makeAllocation(overrides: Partial<AllocationItem> = {}): AllocationItem {
  return {
    asset_id: 'eth',
    symbol: 'ETH',
    name: 'Ethereum',
    value_usd: '4000.00',
    percentage: '100.00',
    quantity: '2.0',
    price_usd: '2000.00',
    price_change_24h_pct: null,
    wallet_count: 1,
    read_status: 'ok',
    included: true,
    ...overrides,
  }
}

const ETH_ALLOCATION = makeAllocation()

const EMPTY_PORTFOLIO: PortfolioResponse = {
  snapshot_id: null,
  membership_revision: null,
  valuation_time: null,
  currency: 'USD',
  priced_subtotal_usd: null,
  total_usd: null,
  quality: makeQuality(),
  balance_block: null,
  balance_block_time: null,
  balance_observed_at: null,
  discovery_completed_at: null,
  holdings: [],
  allocations: [],
  stale_contribution_usd: null,
  request_id: 'req-1',
  generated_at: '2026-01-01T00:00:00Z',
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
}

function mountWithData(portfolio: PortfolioResponse): {
  container: HTMLDivElement
  root: Root
  qc: QueryClient
} {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const qc = makeQueryClient()
  qc.setQueryData(['portfolio'], portfolio)
  act(() => {
    root.render(
      React.createElement(
        QueryClientProvider,
        { client: qc },
        React.createElement(DashboardPage, { setPage: vi.fn() }),
      ),
    )
  })
  return { container, root, qc }
}

// Flush the microtask queue so pending React Query fetches (mocked as
// resolved promises) settle and their re-render lands before assertions run.
async function flush() {
  for (let i = 0; i < 10; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
}

async function unmount(container: HTMLDivElement, root: Root) {
  await act(async () => {
    root.unmount()
  })
  document.body.removeChild(container)
}

const EMPTY_HISTORY = {
  period: '30d' as const,
  items: [],
  next_cursor: null,
  request_id: 'req-1',
  generated_at: '2026-01-01T00:00:00Z',
}
const EMPTY_EVENTS = { total: 0, limit: 7, offset: 0, events: [] }

function historyPoint(overrides: Partial<HistoryPoint> = {}): HistoryPoint {
  return {
    snapshot_id: 'snap',
    snapshotted_at: '2026-01-01T00:00:00Z',
    total_value_usd: null,
    quality: 'complete',
    included_wallet_count: 1,
    included_asset_count: 1,
    has_gap: false,
    is_canonical: true,
    is_gap_marker: false,
    ...overrides,
  }
}

function mockHistoryByPeriod(entries24h: HistoryPoint[]) {
  mockFetchHistory.mockImplementation((period): Promise<HistoryResponse> => {
    if (period === '24h') {
      return Promise.resolve({
        period: '24h',
        items: entries24h,
        next_cursor: null,
        request_id: 'req-1',
        generated_at: '2026-01-01T00:00:00Z',
      })
    }
    return Promise.resolve(EMPTY_HISTORY)
  })
}

describe('DashboardPage', () => {
  beforeEach(() => {
    mockFetchPortfolio.mockResolvedValue(EMPTY_PORTFOLIO)
    mockFetchHistory.mockResolvedValue(EMPTY_HISTORY)
    mockFetchEvents.mockResolvedValue(EMPTY_EVENTS)
    mockFetchAssets.mockResolvedValue(EMPTY_ASSETS)
    mockFetchWallets.mockResolvedValue(walletsResponse(0))
    mockFetchJobs.mockResolvedValue(jobsResponse([]))
  })

  describe('first-run empty state (AUD-1004)', () => {
    it('asks for an address when no wallet is tracked', async () => {
      const { container, root } = mountWithData(EMPTY_PORTFOLIO)
      await flush()
      const note = container.querySelector('[data-testid="empty-portfolio-note"]')
      expect(note?.textContent).toMatch(/add an address/i)
      expect(container.textContent).toContain('No wallets tracked yet')
      await unmount(container, root)
    })

    it('says the first scan is running once an address is added', async () => {
      mockFetchWallets.mockResolvedValue(walletsResponse(1))
      mockFetchJobs.mockResolvedValue(jobsResponse([{ kind: 'discovery', status: 'pending' }]))
      const { container, root } = mountWithData(EMPTY_PORTFOLIO)
      await flush()
      const note = container.querySelector('[data-testid="empty-portfolio-note"]')
      expect(note?.textContent).toMatch(/first scan in progress/i)
      expect(container.textContent).not.toContain('No wallets tracked yet')
      await unmount(container, root)
    })

    it('points at the Wallets page when the scans found nothing', async () => {
      mockFetchWallets.mockResolvedValue(walletsResponse(1))
      mockFetchJobs.mockResolvedValue(jobsResponse([{ kind: 'balances', status: 'completed' }]))
      const { container, root } = mountWithData(EMPTY_PORTFOLIO)
      await flush()
      const note = container.querySelector('[data-testid="empty-portfolio-note"]')
      expect(note?.textContent).toMatch(/no holdings found/i)
      expect(container.textContent).toContain('No holdings found yet')
      expect(container.textContent).not.toContain('No wallets tracked yet')
      await unmount(container, root)
    })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('total display', () => {
    it('shows empty-state note when both total_usd and priced_subtotal_usd are null', async () => {
      const { container, root } = mountWithData(EMPTY_PORTFOLIO)
      expect(container.textContent).toMatch(/no priced holdings/i)
      await unmount(container, root)
    })

    it('shows complete total with "$" when total_usd is present', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '4567.89',
        priced_subtotal_usd: '4567.89',
      })
      expect(container.textContent).toContain('$4,567.89')
      expect(container.textContent).toContain('Portfolio Value')
      expect(container.textContent).not.toContain('incomplete')
      await unmount(container, root)
    })

    it('shows subtotal with "(incomplete)" label when only priced_subtotal_usd is set', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: null,
        priced_subtotal_usd: '1234.00',
        quality: makeQuality({ incomplete: true }),
      })
      expect(container.textContent).toContain('$1,234.00')
      expect(container.textContent).toContain('incomplete')
      await unmount(container, root)
    })

    it('shows stale contribution note when stale_contribution_usd is set', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '500.00',
        priced_subtotal_usd: '500.00',
        stale_contribution_usd: '100.00',
      })
      expect(container.textContent).toMatch(/stale/i)
      expect(container.textContent).toContain('$100.00')
      await unmount(container, root)
    })

    // AUD-974: "Includes $0.00 from stale reads" was noise in the hero.
    it('omits the stale contribution note when the stale amount is zero', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '500.00',
        priced_subtotal_usd: '500.00',
        stale_contribution_usd: '0.00',
      })
      expect(container.textContent).not.toMatch(/from stale reads/i)
      await unmount(container, root)
    })
  })

  describe('24h change', () => {
    it('renders no change row when fewer than two priced points exist in the 24h window', async () => {
      mockHistoryByPeriod([historyPoint({ total_value_usd: '100.00' })])
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '100.00',
        priced_subtotal_usd: '100.00',
      })
      expect(container.querySelector('.metric-change-positive')).toBeNull()
      expect(container.querySelector('.metric-change-negative')).toBeNull()
      expect(container.textContent).not.toMatch(/24h/)
      await unmount(container, root)
    })

    it('does not count gap points with a null value as one of the two required points', async () => {
      mockHistoryByPeriod([
        historyPoint({ snapshotted_at: '2026-01-01T00:00:00Z', total_value_usd: '100.00' }),
        historyPoint({ snapshotted_at: '2026-01-01T06:00:00Z', total_value_usd: null, has_gap: true }),
      ])
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '100.00',
        priced_subtotal_usd: '100.00',
      })
      expect(container.textContent).not.toMatch(/24h/)
      await unmount(container, root)
    })

    it('shows a positive change with sign, percent, and the success color class', async () => {
      mockHistoryByPeriod([
        historyPoint({ snapshotted_at: '2026-01-01T00:00:00Z', total_value_usd: '100.00' }),
        historyPoint({ snapshotted_at: '2026-01-01T12:00:00Z', total_value_usd: '110.00' }),
      ])
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '110.00',
        priced_subtotal_usd: '110.00',
      })
      await flush()
      const changeEl = container.querySelector('.metric-change-positive')
      expect(changeEl).toBeTruthy()
      expect(changeEl?.textContent).toContain('+$10.00')
      expect(changeEl?.textContent).toContain('+10.00%')
      expect(container.querySelector('.metric-change-negative')).toBeNull()
      await unmount(container, root)
    })

    it('shows a negative change with sign, percent, and the danger color class', async () => {
      mockHistoryByPeriod([
        historyPoint({ snapshotted_at: '2026-01-01T00:00:00Z', total_value_usd: '200.00' }),
        historyPoint({ snapshotted_at: '2026-01-01T12:00:00Z', total_value_usd: '150.00' }),
      ])
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '150.00',
        priced_subtotal_usd: '150.00',
      })
      await flush()
      const changeEl = container.querySelector('.metric-change-negative')
      expect(changeEl).toBeTruthy()
      expect(changeEl?.textContent).toContain('-$50.00')
      expect(changeEl?.textContent).toContain('-25.00%')
      expect(container.querySelector('.metric-change-positive')).toBeNull()
      await unmount(container, root)
    })
  })

  describe('data quality summary', () => {
    it('always shows a tracked-holdings note, even with zero holdings', async () => {
      const { container, root } = mountWithData(EMPTY_PORTFOLIO)
      // Neutral until the wallet count answers (AUD-1004), then specific.
      expect(container.textContent).toMatch(/no holdings yet/i)
      await flush()
      expect(container.textContent).toMatch(/no wallets tracked yet/i)
      await unmount(container, root)
    })

    it('shows a priced-count note when some but not all holdings are priced', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        holdings: [
          {
            wallet_id: 'w1',
            asset_id: 'eth',
            contract_address: null,
            is_native: true,
            raw_balance: '1000000000000000000',
            decimals: 18,
            quantity: '1.0',
            price_usd: null,
            value_usd: null,
            included: true,
            metadata_source: 'chain',
            read_status: 'ok',
            block_time: null,
            observed_at: null,
            last_success_at: null,
          },
          {
            wallet_id: 'w1',
            asset_id: 'usdc',
            contract_address: '0xabc',
            is_native: false,
            raw_balance: '1000000',
            decimals: 6,
            quantity: '1.0',
            price_usd: '1.00',
            value_usd: '1.00',
            included: true,
            metadata_source: 'chain',
            read_status: 'ok',
            block_time: null,
            observed_at: null,
            last_success_at: null,
          },
        ],
      })
      expect(container.textContent).toMatch(/1 of 2 with a known price/i)
      await unmount(container, root)
    })

    it('always shows a priced-assets note, falling back to "no balance snapshot" when unset', async () => {
      const { container, root } = mountWithData(EMPTY_PORTFOLIO)
      expect(container.textContent).toMatch(/no balance snapshot yet/i)
      await unmount(container, root)
    })

    it('shows an "as of" date note for priced assets when balance_block_time is set', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        balance_block_time: '2026-03-15T10:00:00Z',
      })
      expect(container.textContent).toMatch(/as of Mar 15/i)
      await unmount(container, root)
    })
  })

  describe('page header', () => {
    // AUD-974: the topbar already says "Overview"; the page no longer repeats
    // it as a breadcrumb + h2 — the portfolio value is the page's lead element.
    it('leads with the portfolio value and a data-freshness line, without repeating the page title', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        balance_block_time: '2026-03-15T10:00:00Z',
        balance_observed_at: '2026-03-15T10:05:00Z',
      })
      expect(container.querySelector('h2')).toBeNull()
      expect(container.textContent).not.toContain('Overview')
      expect(container.firstElementChild?.firstElementChild?.getAttribute('aria-label')).toBe(
        'Portfolio total',
      )
      expect(container.textContent).toMatch(/balances as of/i)
      await unmount(container, root)
    })

    it('shows a fallback subtitle when no balance snapshot exists yet', async () => {
      const { container, root } = mountWithData(EMPTY_PORTFOLIO)
      expect(container.textContent).toMatch(/no balance snapshot yet/i)
      await unmount(container, root)
    })

    it('never renders a raw ISO timestamp on the page', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        balance_block_time: '2026-03-15T10:00:00Z',
        balance_observed_at: '2026-03-15T10:05:00Z',
      })
      expect(container.textContent).not.toMatch(/2026-03-15T10:00:00/)
      expect(container.textContent).not.toMatch(/2026-03-15T10:05:00/)
      await unmount(container, root)
    })

    it('calls setPage("wallets") when the + Add address button is clicked', async () => {
      const setPage = vi.fn()
      const container = document.createElement('div')
      document.body.appendChild(container)
      const root = createRoot(container)
      const qc = makeQueryClient()
      qc.setQueryData(['portfolio'], EMPTY_PORTFOLIO)
      act(() => {
        root.render(
          React.createElement(
            QueryClientProvider,
            { client: qc },
            React.createElement(DashboardPage, { setPage }),
          ),
        )
      })
      const button = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent === '+ Add address',
      )!
      act(() => {
        button.click()
      })
      expect(setPage).toHaveBeenCalledWith('wallets')
      await unmount(container, root)
    })

    // AUD-408: Assets no longer has a sidebar entry, so this header button is
    // the only always-visible way into the token registry.
    it('calls setPage("assets") when the Manage assets button is clicked', async () => {
      const setPage = vi.fn()
      const container = document.createElement('div')
      document.body.appendChild(container)
      const root = createRoot(container)
      const qc = makeQueryClient()
      qc.setQueryData(['portfolio'], EMPTY_PORTFOLIO)
      act(() => {
        root.render(
          React.createElement(
            QueryClientProvider,
            { client: qc },
            React.createElement(DashboardPage, { setPage }),
          ),
        )
      })
      const button = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent === 'Manage assets',
      )!
      act(() => {
        button.click()
      })
      expect(setPage).toHaveBeenCalledWith('assets')
      await unmount(container, root)
    })
  })

  describe('recent events', () => {
    it('shows an honest empty state when there are no events', async () => {
      const { container, root } = mountWithData(EMPTY_PORTFOLIO)
      expect(container.textContent).toMatch(/no on-chain events indexed yet/i)
      expect(container.textContent).not.toMatch(/coming soon/i)
      await unmount(container, root)
    })

    it('renders real events when present', async () => {
      mockFetchEvents.mockResolvedValue({
        total: 1,
        limit: 7,
        offset: 0,
        events: [
          {
            id: 'ev1',
            wallet_id: 'w1',
            tx_hash: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            block_number: 100,
            log_index: 0,
            event_type: 'transfer_in',
            token_address: '0x1234567890abcdef1234567890abcdef12345678',
            counterparty_address: '0xaaaa',
            raw_amount: '1000000',
            indexed_at: '2026-01-01T00:00:00Z',
            asset_id: null,
            symbol: null,
            token_name: null,
            decimals: null,
            amount: null,
            price_usd: null,
            value_usd: null,
            wallet_label: null,
          },
        ],
      })
      const { container, root } = mountWithData(EMPTY_PORTFOLIO)
      await flush()
      expect(container.textContent).not.toMatch(/no on-chain events indexed yet/i)
      expect(container.textContent).not.toMatch(/coming soon/i)
      // Unknown token (no symbol/decimals): honest fallback, not a raw hash.
      expect(container.textContent).toContain('Received 1,000,000 units of 0x1234…5678')
      await unmount(container, root)
    })

    it('renders a human-readable title for a known, priced event', async () => {
      mockFetchEvents.mockResolvedValue({
        total: 1,
        limit: 7,
        offset: 0,
        events: [
          {
            id: 'ev2',
            wallet_id: 'w1',
            tx_hash: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
            block_number: 101,
            log_index: 0,
            event_type: 'transfer_in',
            token_address: '0x1234567890abcdef1234567890abcdef12345678',
            counterparty_address: '0x7a12000000000000000000000000000000c921',
            raw_amount: '2000000000',
            indexed_at: '2026-01-01T00:00:00Z',
            asset_id: 'asset-1',
            symbol: 'USDC',
            token_name: 'USD Coin',
            decimals: 6,
            amount: '2000',
            price_usd: '1',
            value_usd: '2000',
            wallet_label: 'Main Wallet',
          },
        ],
      })
      const { container, root } = mountWithData(EMPTY_PORTFOLIO)
      await flush()
      expect(container.textContent).toContain('Received 2,000 USDC from 0x7a12…c921')
      expect(container.textContent).toContain('Main Wallet')
      expect(container.textContent).toContain('+$2,000.00')
      await unmount(container, root)
    })

    it('has no "AI Focus" placeholder on the page', async () => {
      const { container, root } = mountWithData(EMPTY_PORTFOLIO)
      expect(container.textContent).not.toMatch(/AI Focus/i)
      await unmount(container, root)
    })

    it('calls setPage("events") when "View all" is clicked', async () => {
      const setPage = vi.fn()
      const container = document.createElement('div')
      document.body.appendChild(container)
      const root = createRoot(container)
      const qc = makeQueryClient()
      qc.setQueryData(['portfolio'], EMPTY_PORTFOLIO)
      act(() => {
        root.render(
          React.createElement(
            QueryClientProvider,
            { client: qc },
            React.createElement(DashboardPage, { setPage }),
          ),
        )
      })
      const button = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent === 'View all',
      )!
      act(() => {
        button.click()
      })
      expect(setPage).toHaveBeenCalledWith('events')
      await unmount(container, root)
    })
  })

  describe('quality notices', () => {
    it('shows stale_prices notice when quality flag is set', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        quality: makeQuality({ stale_prices: true }),
      })
      expect(container.textContent).toMatch(/price data is stale/i)
      await unmount(container, root)
    })

    it('shows stale_balances notice when quality flag is set', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        quality: makeQuality({ stale_balances: true }),
      })
      expect(container.textContent).toMatch(/balance reads are stale/i)
      await unmount(container, root)
    })

    it('shows no quality notices when all flags are false', async () => {
      const { container, root } = mountWithData(EMPTY_PORTFOLIO)
      expect(container.querySelector('[aria-label="Data quality notices"]')).toBeNull()
      await unmount(container, root)
    })
  })

  describe('allocation section', () => {
    it('shows allocation unavailable note when allocations array is empty and holdings exist', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        holdings: [makeHolding({ price_usd: null, value_usd: null })],
        allocations: [],
      })
      expect(container.textContent).toMatch(/no priced holdings/i)
      await unmount(container, root)
    })

    it('renders allocation section when allocations are present', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '4000.00',
        priced_subtotal_usd: '4000.00',
        allocations: [ETH_ALLOCATION],
      })
      expect(container.querySelector('[aria-label="Asset allocation"]')).toBeTruthy()
      expect(container.textContent).toContain('ETH')
      await unmount(container, root)
    })

    it('puts the structure beside the chart, In focus under it, then assets, then events beside news (AUD-974, AUD-978)', async () => {
      mockFetchHistory.mockResolvedValue({
        period: '30d' as const,
        items: [historyPoint({ total_value_usd: '4000.00' })],
        next_cursor: null,
        request_id: 'req-1',
        generated_at: '2026-01-01T00:00:00Z',
      })
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '4000.00',
        priced_subtotal_usd: '4000.00',
        allocations: [ETH_ALLOCATION],
      })
      await vi.waitFor(() => {
        expect(container.querySelector('[aria-label="Portfolio value history"]')).toBeTruthy()
      })
      expect(container.querySelector('.dashboard-left > [aria-label="Portfolio value history"]')).toBeTruthy()
      expect(container.querySelector('.dashboard-right > [aria-label="Allocation summary"]')).toBeTruthy()
      expect(container.querySelector('.dashboard-right > [aria-label="In focus"]')).toBeTruthy()
      const order = Array.from(
        container.querySelectorAll(
          [
            'Portfolio total',
            'Portfolio value history',
            'Allocation summary',
            'In focus',
            'Asset allocation',
            'Recent events',
            'My assets news',
          ]
            .map((l) => `section[aria-label="${l}"]`)
            .join(','),
        ),
      ).map((el) => el.getAttribute('aria-label'))
      expect(order).toEqual([
        'Portfolio total',
        'Portfolio value history',
        'Allocation summary',
        'In focus',
        'Asset allocation',
        'Recent events',
        'My assets news',
      ])
      await unmount(container, root)
    })

    it('does not render the allocation list when allocations are empty', async () => {
      const { container, root } = mountWithData(EMPTY_PORTFOLIO)
      expect(container.querySelector('[aria-label="Asset allocation"]')).toBeNull()
      await unmount(container, root)
    })

    it('renders the Refresh balances / Discover tokens scan controls in the card header', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '4000.00',
        priced_subtotal_usd: '4000.00',
        allocations: [ETH_ALLOCATION],
      })
      expect(
        Array.from(container.querySelectorAll('button')).some((b) => b.textContent === 'Refresh balances'),
      ).toBe(true)
      expect(
        Array.from(container.querySelectorAll('button')).some((b) => b.textContent === 'Discover tokens'),
      ).toBe(true)
      await unmount(container, root)
    })

    it('styles the scan controls with the shared Folio button classes (AUD-415)', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '4000.00',
        priced_subtotal_usd: '4000.00',
        allocations: [ETH_ALLOCATION],
      })
      const scanButtons = Array.from(container.querySelectorAll('.scan-status button'))
      expect(scanButtons.length).toBe(2)
      for (const btn of scanButtons) {
        expect(btn.className).toContain('btn')
        expect(btn.className).toContain('btn-sm')
        expect(btn.className).toContain('btn-secondary')
        expect(btn.querySelector('svg')).not.toBeNull()
      }
      await unmount(container, root)
    })

    it('still shows the allocation card (not the unavailable alert) when only unpriced assets exist', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        holdings: [makeHolding({ asset_id: 'xyz', value_usd: null, price_usd: null })],
        allocations: [
          {
            asset_id: 'xyz',
            symbol: 'XYZ',
            name: 'XYZ Token',
            value_usd: null,
            percentage: '0',
            quantity: '5.0',
            price_usd: null,
            price_change_24h_pct: null,
            wallet_count: 1,
            read_status: 'ok',
            included: true,
          },
        ],
      })
      expect(container.querySelector('[aria-label="Asset allocation"]')).toBeTruthy()
      expect(container.textContent).not.toMatch(/allocation unavailable/i)
      expect(container.textContent).toContain('unpriced')
      await unmount(container, root)
    })
  })

  describe('attention row', () => {
    it('keeps only the compact news below the assets (In focus moved beside the chart), with no per-asset news stack', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '4000.00',
        priced_subtotal_usd: '4000.00',
        allocations: [ETH_ALLOCATION],
      })
      const labels = Array.from(container.querySelectorAll('.dashboard-attention > section')).map((e) =>
        e.getAttribute('aria-label'),
      )
      expect(labels).toEqual(['My assets news'])
      expect(container.querySelector('[aria-label="Asset news"]')).toBeNull()
      await unmount(container, root)
    })

    it('passes only priced, included allocations to the compact news panel', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '4000.00',
        priced_subtotal_usd: '4000.00',
        allocations: [
          ETH_ALLOCATION,
          makeAllocation({
            asset_id: 'xyz',
            symbol: 'XYZ',
            value_usd: null,
            percentage: '0',
            quantity: '5.0',
            price_usd: null,
          }),
        ],
      })
      expect(container.querySelector('[aria-label="My assets news"]')?.textContent).toBe('1 assets')
      await unmount(container, root)
    })
  })

  describe('excluded-only state', () => {
    it('shows excluded-only note when all holdings are excluded', async () => {
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        holdings: [
          {
            wallet_id: 'w1',
            asset_id: 'eth',
            contract_address: null,
            is_native: true,
            raw_balance: '1000000000000000000',
            decimals: 18,
            quantity: '1.0',
            price_usd: '2000.00',
            value_usd: '2000.00',
            included: false,
            metadata_source: 'chain',
            read_status: 'ok',
            block_time: null,
            observed_at: null,
            last_success_at: null,
          },
        ],
        allocations: [],
      })
      expect(container.textContent).toMatch(/all holdings are excluded/i)
      await unmount(container, root)
    })
  })

  describe('portfolio value history range switcher', () => {
    const HISTORY_WITH_ENTRIES = {
      period: '30d' as const,
      items: [
        {
          snapshot_id: 'h1',
          snapshotted_at: '2026-01-15T00:00:00Z',
          total_value_usd: '191000.00',
          quality: 'complete' as const,
          included_wallet_count: 1,
          included_asset_count: 1,
          has_gap: false,
          is_canonical: true,
          is_gap_marker: false,
        },
      ],
      next_cursor: null,
      request_id: 'req-1',
      generated_at: '2026-01-15T00:00:00Z',
    }

    async function waitForRangeButtons(container: HTMLDivElement): Promise<HTMLButtonElement[]> {
      let buttons: HTMLButtonElement[] = []
      await vi.waitFor(() => {
        buttons = Array.from(container.querySelectorAll('.range-switcher-btn')) as HTMLButtonElement[]
        expect(buttons.length).toBeGreaterThan(0)
      })
      return buttons
    }

    it('renders all six range segments defaulting to 1M', async () => {
      mockFetchHistory.mockResolvedValue(HISTORY_WITH_ENTRIES)
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '4000.00',
        priced_subtotal_usd: '4000.00',
      })
      const buttons = await waitForRangeButtons(container)
      expect(buttons.map((b) => b.textContent)).toEqual(['1D', '1W', '1M', '3M', '1Y', 'All'])
      const active = buttons.find((b) => b.getAttribute('aria-pressed') === 'true')
      expect(active?.textContent).toBe('1M')
      expect(mockFetchHistory).toHaveBeenCalledWith('30d')
      await unmount(container, root)
    })

    it('switching range requests the matching period from the API', async () => {
      mockFetchHistory.mockResolvedValue(HISTORY_WITH_ENTRIES)
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '4000.00',
        priced_subtotal_usd: '4000.00',
      })
      const buttons = await waitForRangeButtons(container)
      const dayButton = buttons.find((b) => b.textContent === '1D')
      expect(dayButton).toBeTruthy()
      await act(async () => {
        dayButton?.click()
      })
      expect(mockFetchHistory).toHaveBeenCalledWith('24h')
      expect(dayButton?.getAttribute('aria-pressed')).toBe('true')
      await unmount(container, root)
    })

    // AUD-455: 3M/1Y arrived with the History page's removal; the backend has
    // served both windows since AUD-376.
    it('requests the 1-year window when 1Y is selected', async () => {
      mockFetchHistory.mockResolvedValue(HISTORY_WITH_ENTRIES)
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '4000.00',
        priced_subtotal_usd: '4000.00',
      })
      const buttons = await waitForRangeButtons(container)
      const yearButton = buttons.find((b) => b.textContent === '1Y')
      expect(yearButton).toBeTruthy()
      await act(async () => {
        yearButton?.click()
      })
      expect(mockFetchHistory).toHaveBeenCalledWith('1y')
      expect(yearButton?.getAttribute('aria-pressed')).toBe('true')
      await unmount(container, root)
    })

    it('shows no data-quality notices when every point is clean', async () => {
      mockFetchHistory.mockResolvedValue(HISTORY_WITH_ENTRIES)
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '4000.00',
        priced_subtotal_usd: '4000.00',
      })
      await waitForRangeButtons(container)
      expect(container.querySelectorAll('.notice-item')).toHaveLength(0)
      expect(container.querySelector('.notice-badge')).toBeNull()
      await unmount(container, root)
    })

    // AUD-686: the explanations are collapsed behind a warning triangle, so
    // nothing is in the DOM until the badge is opened.
    it('explains gap, stale, incomplete and invalidated points', async () => {
      mockFetchHistory.mockResolvedValue({
        ...HISTORY_WITH_ENTRIES,
        items: [
          { ...HISTORY_WITH_ENTRIES.items[0], snapshot_id: 'g', is_gap_marker: true },
          { ...HISTORY_WITH_ENTRIES.items[0], snapshot_id: 's', quality: 'stale' as const },
          { ...HISTORY_WITH_ENTRIES.items[0], snapshot_id: 'p', quality: 'partial' as const },
          { ...HISTORY_WITH_ENTRIES.items[0], snapshot_id: 'i', is_canonical: false },
        ],
      })
      const { container, root } = mountWithData({
        ...EMPTY_PORTFOLIO,
        total_usd: '4000.00',
        priced_subtotal_usd: '4000.00',
      })
      await waitForRangeButtons(container)

      // Collapsed by default — no banner text eating chart space.
      expect(container.querySelectorAll('.notice-item')).toHaveLength(0)
      const trigger = container.querySelector<HTMLButtonElement>('.notice-badge-trigger')
      expect(trigger).toBeTruthy()
      expect(trigger?.getAttribute('aria-expanded')).toBe('false')
      expect(trigger?.getAttribute('aria-label')).toContain('4 notices')

      await act(async () => {
        trigger?.click()
      })
      expect(trigger?.getAttribute('aria-expanded')).toBe('true')

      const notices = Array.from(container.querySelectorAll('.notice-item')).map((n) => n.textContent ?? '')
      expect(notices).toHaveLength(4)
      expect(notices.some((t) => t.includes('gaps'))).toBe(true)
      expect(notices.some((t) => t.includes('stale'))).toBe(true)
      expect(notices.some((t) => t.includes('incomplete'))).toBe(true)
      expect(notices.some((t) => t.includes('invalidated'))).toBe(true)
      await unmount(container, root)
    })
  })

  describe('loading and error states', () => {
    it('shows loading indicator while portfolio is pending', async () => {
      mockFetchPortfolio.mockReturnValue(new Promise(() => {}))
      const container = document.createElement('div')
      document.body.appendChild(container)
      const root = createRoot(container)
      const qc = makeQueryClient()
      await act(async () => {
        root.render(
          React.createElement(
            QueryClientProvider,
            { client: qc },
            React.createElement(DashboardPage, { setPage: vi.fn() }),
          ),
        )
      })
      expect(container.textContent).toMatch(/loading/i)
      await act(async () => {
        root.unmount()
      })
      document.body.removeChild(container)
    })
  })
  describe('instant exclude/include (AUD-448)', () => {
    // The founder's report: pressing Exclude left the row in the table with
    // "Applies next snapshot" on it and the percentages untouched. The table,
    // the share bars and the Portfolio Value card must all move on the click
    // itself, with no snapshot and no round trip to wait for.
    const TWO_ASSET_PORTFOLIO: PortfolioResponse = {
      ...EMPTY_PORTFOLIO,
      snapshot_id: 'snap-1',
      priced_subtotal_usd: '4000.00',
      total_usd: '4000.00',
      balance_block: 100,
      holdings: [
        makeHolding({ asset_id: 'eth', value_usd: '3000.00' }),
        makeHolding({ asset_id: 'omg', value_usd: '1000.00' }),
      ],
      allocations: [
        makeAllocation({ asset_id: 'eth', symbol: 'ETH', value_usd: '3000.00', percentage: '75.00' }),
        makeAllocation({ asset_id: 'omg', symbol: 'OMG', value_usd: '1000.00', percentage: '25.00' }),
      ],
    }

    it('redraws the table and the total on the click, before the server answers', async () => {
      // A patch that never settles: whatever the UI shows is owed entirely to
      // the local recomputation, not to a refetch.
      mockPatchAsset.mockReturnValue(new Promise(() => {}))
      const { container, root } = mountWithData(TWO_ASSET_PORTFOLIO)
      await flush()

      expect(container.textContent).toContain('$4,000.00')

      await act(async () => {
        ;(container.querySelector('[aria-label="Actions for OMG"]') as HTMLButtonElement).click()
      })
      await act(async () => {
        ;(container.querySelector('[aria-label="Exclude OMG"]') as HTMLButtonElement).click()
      })

      // The row is gone from the table — not badged and left in place.
      expect(container.querySelector('[aria-label="Actions for OMG"]')).toBeNull()
      expect(container.textContent).not.toContain('Applies next snapshot')

      // The survivor is the whole portfolio now, and the headline agrees.
      expect(container.textContent).toContain('100.00%')
      expect(container.textContent).toContain('$3,000.00')
      expect(container.textContent).not.toContain('$4,000.00')

      await unmount(container, root)
    })

    it('puts the asset back on the click too, without waiting for a refetch', async () => {
      mockPatchAsset.mockReturnValue(new Promise(() => {}))
      const { container, root } = mountWithData({
        ...TWO_ASSET_PORTFOLIO,
        priced_subtotal_usd: '3000.00',
        total_usd: '3000.00',
        holdings: [
          makeHolding({ asset_id: 'eth', value_usd: '3000.00' }),
          makeHolding({ asset_id: 'omg', value_usd: '1000.00', included: false }),
        ],
        allocations: [
          makeAllocation({ asset_id: 'eth', symbol: 'ETH', value_usd: '3000.00', percentage: '100.00' }),
          makeAllocation({
            asset_id: 'omg',
            symbol: 'OMG',
            value_usd: '1000.00',
            percentage: '0',
            included: false,
          }),
        ],
      })
      await flush()

      const spoiler = container.querySelector(
        '.allocation-excluded-strip .allocation-spoiler',
      ) as HTMLButtonElement
      await act(async () => {
        spoiler.click()
      })
      await act(async () => {
        ;(container.querySelector('[aria-label="Include OMG"]') as HTMLButtonElement).click()
      })

      // Back in the table with its share, and the total restored — the value
      // was never thrown away, so nothing had to be re-scanned.
      expect(container.querySelector('[aria-label="Actions for OMG"]')).toBeTruthy()
      expect(container.textContent).toContain('$4,000.00')
      expect(container.textContent).toContain('75.00%')

      await unmount(container, root)
    })

    it('snaps the row back when the server rejects the toggle', async () => {
      mockPatchAsset.mockRejectedValue(new Error('network down'))
      const { container, root } = mountWithData(TWO_ASSET_PORTFOLIO)
      await flush()

      await act(async () => {
        ;(container.querySelector('[aria-label="Actions for OMG"]') as HTMLButtonElement).click()
      })
      await act(async () => {
        ;(container.querySelector('[aria-label="Exclude OMG"]') as HTMLButtonElement).click()
      })
      await flush()

      // Nothing was persisted, so the row and the total must not pretend otherwise.
      expect(container.querySelector('[aria-label="Actions for OMG"]')).toBeTruthy()
      expect(container.textContent).toContain('$4,000.00')

      await unmount(container, root)
    })

    it('refetches the chart so the curve cannot disagree with the total', async () => {
      mockPatchAsset.mockResolvedValue({} as never)
      const { container, root, qc } = mountWithData(TWO_ASSET_PORTFOLIO)
      await flush()
      const invalidate = vi.spyOn(qc, 'invalidateQueries')

      await act(async () => {
        ;(container.querySelector('[aria-label="Actions for OMG"]') as HTMLButtonElement).click()
      })
      await act(async () => {
        ;(container.querySelector('[aria-label="Exclude OMG"]') as HTMLButtonElement).click()
      })
      await flush()

      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['history'] })
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['portfolio'] })

      await unmount(container, root)
    })

    // AUD-535: the founder asked that Exclude also move the Allocation rail.
    // The rail is fed the same re-cut payload as the table, so the excluded
    // asset must leave its legend and the survivors must reweight to 100% —
    // on the click, with the patch still in flight.
    it('drops the asset out of the Allocation rail and reweights it', async () => {
      mockPatchAsset.mockReturnValue(new Promise(() => {}))
      const { container, root } = mountWithData(TWO_ASSET_PORTFOLIO)
      await flush()

      const rail = () => container.querySelector('.dashboard-right [aria-label="Allocation summary"]')!
      expect(rail().textContent).toContain('OMG')
      expect(rail().textContent).toContain('25.0%')

      await act(async () => {
        ;(container.querySelector('[aria-label="Actions for OMG"]') as HTMLButtonElement).click()
      })
      await act(async () => {
        ;(container.querySelector('[aria-label="Exclude OMG"]') as HTMLButtonElement).click()
      })

      expect(rail().textContent).not.toContain('OMG')
      expect(rail().textContent).toContain('ETH')
      expect(rail().textContent).toContain('100.0%')
      expect(rail().querySelectorAll('.allocation-summary-segment')).toHaveLength(1)

      await unmount(container, root)
    })
  })
})
