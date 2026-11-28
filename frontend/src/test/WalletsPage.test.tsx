import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('../api/client', async () => {
  const { MockApiError } = await import('./mockApiError')
  return {
    fetchWallets: vi.fn(),
    fetchPortfolio: vi.fn(),
    addWallet: vi.fn(),
    patchWallet: vi.fn(),
    triggerJob: vi.fn(),
    ApiError: MockApiError,
  }
})

import WalletsPage from '../pages/WalletsPage'
import { fetchPortfolio, fetchWallets, patchWallet, triggerJob } from '../api/client'
import type { Holding, PortfolioResponse, WalletItem } from '../api/client'

const mockFetchWallets = vi.mocked(fetchWallets)
const mockPatchWallet = vi.mocked(patchWallet)
const mockTriggerJob = vi.mocked(triggerJob)
const mockFetchPortfolio = vi.mocked(fetchPortfolio)

function holding(overrides: Partial<Holding>): Holding {
  return {
    wallet_id: 'w1',
    asset_id: 'eth',
    contract_address: null,
    is_native: true,
    raw_balance: '1',
    decimals: 18,
    quantity: '1',
    price_usd: '1000',
    value_usd: '1000',
    included: true,
    metadata_source: 'catalog',
    read_status: 'ok',
    block_time: null,
    observed_at: '2026-01-01T00:00:00Z',
    last_success_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

function makePortfolio(holdings: Holding[]): PortfolioResponse {
  return { holdings, allocations: [] } as unknown as PortfolioResponse
}

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll('button')).find((b) => b.textContent === text) as
    HTMLButtonElement | undefined
}

async function openMenu(container: HTMLElement) {
  const trigger = container.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement
  expect(trigger).toBeTruthy()
  await act(async () => {
    trigger.click()
  })
}

const WALLET_1: WalletItem = {
  id: 'w1',
  address: '0xABCDEF1234567890ABCDef1234567890abcdef12',
  label: 'My Cold Wallet',
  chain_id: 1,
  tracking_active: true,
  coverage: null,
  created_at: '2026-01-01T00:00:00Z',
}

function makeWalletsResponse(items = [WALLET_1], next_cursor: string | null = null) {
  return {
    items,
    next_cursor,
    request_id: 'r1',
    generated_at: '2026-01-01T00:00:00Z',
  }
}

function mountPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(React.createElement(QueryClientProvider, { client: qc }, React.createElement(WalletsPage)))
  })
  return { container, root }
}

describe('WalletsPage', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    mockFetchPortfolio.mockResolvedValue(makePortfolio([]))
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    document.body.removeChild(container)
    vi.clearAllMocks()
  })

  it('renders wallet list', async () => {
    mockFetchWallets.mockResolvedValue(makeWalletsResponse())
    ;({ container, root } = mountPage())
    await vi.waitFor(() => expect(container.textContent).toContain('My Cold Wallet'))
  })

  it('sends null when label is empty on submit', async () => {
    // Wallet with no label — edit input starts empty; submitting should send null
    const noLabelWallet = { ...WALLET_1, label: null }
    mockFetchWallets.mockResolvedValue(makeWalletsResponse([noLabelWallet]))
    mockPatchWallet.mockResolvedValue(noLabelWallet)
    ;({ container, root } = mountPage())

    await vi.waitFor(() => expect(container.textContent).toContain('Unnamed address'))

    // Rename lives in the ⋯ menu (AUD-975)
    await openMenu(container)
    const renameBtn = buttonByText(container, 'Rename')!
    await act(async () => {
      renameBtn.click()
    })

    // Input starts empty; submit the form immediately
    const form = container.querySelector('form[aria-label="Edit label"]') as HTMLFormElement
    expect(form).toBeTruthy()
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })

    expect(mockPatchWallet).toHaveBeenCalledWith('w1', { label: null })
  })

  it('does not show Load more button when next_cursor is null', async () => {
    mockFetchWallets.mockResolvedValue(makeWalletsResponse([WALLET_1], null))
    ;({ container, root } = mountPage())
    await vi.waitFor(() => expect(container.textContent).toContain('My Cold Wallet'))
    const loadMore = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Load more',
    )
    expect(loadMore).toBeUndefined()
  })

  it('shows Load more button when next_cursor is non-null', async () => {
    mockFetchWallets.mockResolvedValueOnce(makeWalletsResponse([WALLET_1], 'cursor-abc'))
    ;({ container, root } = mountPage())
    await vi.waitFor(() => {
      const btn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Load more')
      expect(btn).toBeTruthy()
    })
  })

  it('fetches next page when Load more is clicked', async () => {
    const WALLET_2 = {
      ...WALLET_1,
      id: 'w2',
      address: '0xBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      label: 'Hot wallet',
    }
    mockFetchWallets
      .mockResolvedValueOnce(makeWalletsResponse([WALLET_1], 'cursor-abc'))
      .mockResolvedValueOnce(makeWalletsResponse([WALLET_2], null))
    ;({ container, root } = mountPage())

    await vi.waitFor(() => {
      const btn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Load more')
      expect(btn).toBeTruthy()
    })

    const loadMoreBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Load more',
    )!
    await act(async () => {
      loadMoreBtn.click()
    })

    await vi.waitFor(() => expect(container.textContent).toContain('Hot wallet'))
    expect(mockFetchWallets).toHaveBeenCalledTimes(2)
    expect(mockFetchWallets).toHaveBeenNthCalledWith(2, 'cursor-abc')
  })

  it('posts wallet_id when a card refresh button is clicked', async () => {
    mockFetchWallets.mockResolvedValue(makeWalletsResponse())
    mockTriggerJob.mockResolvedValue({ run_id: 'r1', coalesced: false })
    ;({ container, root } = mountPage())

    await vi.waitFor(() => expect(container.textContent).toContain('My Cold Wallet'))

    const refreshBtn = container.querySelector(
      `button[aria-label="Refresh balances for ${WALLET_1.address}"]`,
    ) as HTMLButtonElement
    expect(refreshBtn).toBeTruthy()
    await act(async () => {
      refreshBtn.click()
    })

    expect(mockTriggerJob).toHaveBeenCalledWith('balances', WALLET_1.id)
  })

  it('posts wallet_id when a card discover button is clicked', async () => {
    mockFetchWallets.mockResolvedValue(makeWalletsResponse())
    mockTriggerJob.mockResolvedValue({ run_id: 'r1', coalesced: false })
    ;({ container, root } = mountPage())

    await vi.waitFor(() => expect(container.textContent).toContain('My Cold Wallet'))

    const discoverBtn = container.querySelector(
      `button[aria-label="Discover tokens for ${WALLET_1.address}"]`,
    ) as HTMLButtonElement
    expect(discoverBtn).toBeTruthy()
    await act(async () => {
      discoverBtn.click()
    })

    expect(mockTriggerJob).toHaveBeenCalledWith('discovery', WALLET_1.id)
  })

  it('shows the queued/error message on its own card only, not a sibling card', async () => {
    const WALLET_2: WalletItem = {
      ...WALLET_1,
      id: 'w2',
      address: '0xBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      label: 'Hot wallet',
    }
    mockFetchWallets.mockResolvedValue(makeWalletsResponse([WALLET_1, WALLET_2]))
    mockTriggerJob.mockResolvedValueOnce({ run_id: 'r1', coalesced: false })
    ;({ container, root } = mountPage())

    await vi.waitFor(() => expect(container.textContent).toContain('Hot wallet'))

    const refreshBtn = container.querySelector(
      `button[aria-label="Refresh balances for ${WALLET_1.address}"]`,
    ) as HTMLButtonElement
    await act(async () => {
      refreshBtn.click()
    })

    await vi.waitFor(() => {
      const cards = Array.from(container.querySelectorAll('li.wallet-card'))
      expect(cards[0].textContent).toContain('Balance refresh queued.')
      expect(cards[1].textContent).not.toContain('Balance refresh queued.')
    })
  })

  it('still posts the page-level refresh button with no wallet_id', async () => {
    mockFetchWallets.mockResolvedValue(makeWalletsResponse())
    mockTriggerJob.mockResolvedValue({ run_id: 'r1', coalesced: false })
    ;({ container, root } = mountPage())

    await vi.waitFor(() => expect(container.textContent).toContain('My Cold Wallet'))

    const pageRefreshBtn = container.querySelector(
      'button[aria-label="Refresh all balances"]',
    ) as HTMLButtonElement
    expect(pageRefreshBtn).toBeTruthy()
    await act(async () => {
      pageRefreshBtn.click()
    })

    expect(mockTriggerJob).toHaveBeenCalledWith('balances')
    expect(mockTriggerJob).not.toHaveBeenCalledWith('balances', WALLET_1.id)
  })

  it('offers Resume tracking as the main action for a non-tracked wallet', async () => {
    const stoppedWallet = { ...WALLET_1, tracking_active: false }
    mockFetchWallets.mockResolvedValue(makeWalletsResponse([stoppedWallet]))
    mockPatchWallet.mockResolvedValue({ ...stoppedWallet, tracking_active: true })
    ;({ container, root } = mountPage())

    await vi.waitFor(() => expect(container.textContent).toContain('My Cold Wallet'))

    expect(
      container.querySelector(`button[aria-label="Refresh balances for ${WALLET_1.address}"]`),
    ).toBeNull()
    expect(container.querySelector(`button[aria-label="Discover tokens for ${WALLET_1.address}"]`)).toBeNull()
    expect(container.textContent).toContain('Not tracked')

    const resume = container.querySelector(
      `button[aria-label="Resume tracking ${WALLET_1.address}"]`,
    ) as HTMLButtonElement
    await act(async () => {
      resume.click()
    })
    expect(mockPatchWallet).toHaveBeenCalledWith('w1', { tracking_active: true })
  })

  it('shows the wallet value and last update from the portfolio snapshot', async () => {
    mockFetchWallets.mockResolvedValue(makeWalletsResponse())
    mockFetchPortfolio.mockResolvedValue(
      makePortfolio([
        holding({ asset_id: 'eth', value_usd: '1000.50' }),
        holding({ asset_id: 'usdc', value_usd: '250.25', last_success_at: new Date().toISOString() }),
        // Excluded assets stay out of the card, as they do out of the total.
        holding({ asset_id: 'junk', value_usd: '99999', included: false }),
        holding({ wallet_id: 'other', value_usd: '5' }),
      ]),
    )
    ;({ container, root } = mountPage())

    await vi.waitFor(() => expect(container.textContent).toContain('$1,250.75'))
    expect(container.textContent).toMatch(/Updated (just now|\d+ min ago)/)
  })

  it('shows the network, a short address and a copy button instead of the full address', async () => {
    mockFetchWallets.mockResolvedValue(makeWalletsResponse())
    ;({ container, root } = mountPage())

    await vi.waitFor(() => expect(container.textContent).toContain('My Cold Wallet'))
    expect(container.textContent).toContain('Ethereum')
    expect(container.textContent).toContain('0xABCD…ef12')
    expect(container.querySelector(`button[aria-label="Copy address ${WALLET_1.address}"]`)).toBeTruthy()
  })

  it('keeps a single main action on the card and moves Stop tracking and Delete into the ⋯ menu', async () => {
    mockFetchWallets.mockResolvedValue(makeWalletsResponse())
    ;({ container, root } = mountPage())

    await vi.waitFor(() => expect(container.textContent).toContain('My Cold Wallet'))
    expect(container.querySelector(`button[aria-label="Delete ${WALLET_1.address} permanently"]`)).toBeNull()
    expect(container.querySelector('button[aria-label="Stop tracking this address"]')).toBeNull()

    await openMenu(container)
    expect(
      container.querySelector(`button[aria-label="Delete ${WALLET_1.address} permanently"]`),
    ).toBeTruthy()
    expect(container.querySelector('button[aria-label="Stop tracking this address"]')).toBeTruthy()
  })

  it('explains a token search that never ran in plain words', async () => {
    mockFetchWallets.mockResolvedValue(makeWalletsResponse())
    ;({ container, root } = mountPage())

    await vi.waitFor(() => expect(container.textContent).toContain('Token search hasn’t run yet'))
    expect(container.textContent).not.toContain('Discovery not started')
    expect(buttonByText(container, 'Search for tokens')).toBeTruthy()
  })

  it('uses one name for adding an address and says it is watch-only', async () => {
    mockFetchWallets.mockResolvedValue(makeWalletsResponse())
    ;({ container, root } = mountPage())

    await vi.waitFor(() => expect(container.textContent).toContain('My Cold Wallet'))
    const add = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add address'),
    )!
    await act(async () => {
      add.click()
    })
    const dialog = container.querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('aria-label')).toBe('Add address')
    expect(dialog.textContent).toMatch(/watch-only/i)
    expect(dialog.textContent).toMatch(/no wallet connection/i)
  })
})
