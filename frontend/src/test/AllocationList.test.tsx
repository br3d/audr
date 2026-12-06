import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('../api/client', async () => {
  const { MockApiError } = await import('./mockApiError')
  return {
    fetchAssets: vi.fn(),
    patchAsset: vi.fn(),
    ApiError: MockApiError,
  }
})

import AllocationList, { splitAllocations } from '../components/AllocationList'
import { monogram } from '../components/AssetEmblem'
import { fetchAssets, patchAsset } from '../api/client'
import type { AllocationItem, AssetItem, AssetsResponse } from '../api/client'

const mockFetchAssets = vi.mocked(fetchAssets)
const mockPatchAsset = vi.mocked(patchAsset)

/** Most cases render the table, not the toggle; the owner of the toggle is DashboardPage. */
const noopToggle = async (): Promise<void> => {}

function makeAssetsResponse(items: AssetItem[] = []): AssetsResponse {
  return {
    items,
    next_cursor: null,
    excluded_count: items.filter((a) => a.excluded).length,
    request_id: 'r1',
    generated_at: '2026-01-01T00:00:00Z',
  }
}

function render(ui: React.ReactElement): { container: HTMLDivElement; root: Root; qc: QueryClient } {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(React.createElement(QueryClientProvider, { client: qc }, ui))
  })
  return { container, root, qc }
}

async function unmount(container: HTMLDivElement, root: Root) {
  await act(async () => {
    root.unmount()
  })
  document.body.removeChild(container)
}

function makeItem(overrides: Partial<AllocationItem> = {}): AllocationItem {
  return {
    asset_id: 'eth',
    symbol: 'ETH',
    name: 'Ethereum',
    value_usd: '3456.78',
    percentage: '75.50',
    quantity: '1.5',
    price_usd: '2304.52',
    price_change_24h_pct: '2.84',
    wallet_count: 1,
    read_status: 'ok',
    included: true,
    ...overrides,
  }
}

const ITEMS: AllocationItem[] = [
  makeItem({ asset_id: 'eth', symbol: 'ETH', name: 'Ethereum', value_usd: '3456.78', percentage: '75.50' }),
  makeItem({
    asset_id: 'usdc',
    symbol: 'USDC',
    name: 'USD Coin',
    value_usd: '1122.00',
    percentage: '24.50',
    quantity: '1122.0',
    price_usd: '1.00',
    price_change_24h_pct: '0.00',
  }),
]

/** Two significant holdings plus a long tail of dust — exercises the spoiler. */
function dustyPortfolio(dustCount: number): AllocationItem[] {
  const items: AllocationItem[] = [
    makeItem({ asset_id: 'eth', symbol: 'ETH', value_usd: '9000.00', percentage: '90.00' }),
    makeItem({ asset_id: 'usdc', symbol: 'USDC', value_usd: '500.00', percentage: '5.00' }),
  ]
  for (let i = 0; i < dustCount; i += 1) {
    items.push(
      makeItem({
        asset_id: `dust-${i}`,
        symbol: `DST${i}`,
        value_usd: '10.00',
        percentage: '0.10',
      }),
    )
  }
  return items
}

describe('AllocationList', () => {
  beforeEach(() => {
    mockFetchAssets.mockResolvedValue(makeAssetsResponse())
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('empty state', () => {
    it('renders an explanatory note when items array is empty', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={[]} />)
      const note = container.querySelector('[role="note"]')
      expect(note).toBeTruthy()
      expect(note!.textContent).toMatch(/no allocation/i)
      await unmount(container, root)
    })

    it('does not render a table when items array is empty', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={[]} />)
      expect(container.querySelector('table')).toBeNull()
      await unmount(container, root)
    })
  })

  describe('data rows', () => {
    it('renders one row per item', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      expect(container.querySelectorAll('tbody tr').length).toBe(2)
      await unmount(container, root)
    })

    it('renders one row per asset even when it is held in multiple wallets (AUD-404 dedup)', async () => {
      // Backend aggregates per asset_id across wallets; the frontend must not
      // re-split that back into one row per wallet.
      const twoWallets = [makeItem({ asset_id: 'eth', symbol: 'ETH', wallet_count: 2 })]
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={twoWallets} />)
      expect(container.querySelectorAll('tbody tr').length).toBe(1)
      await unmount(container, root)
    })

    it('displays the symbol in each row', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      expect(container.textContent).toContain('ETH')
      expect(container.textContent).toContain('USDC')
      await unmount(container, root)
    })

    it('displays formatted USD values using MoneyValue', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      expect(container.textContent).toContain('$3,456.78')
      expect(container.textContent).toContain('$1,122.00')
      await unmount(container, root)
    })

    it('displays percentage values with a % suffix', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      expect(container.textContent).toContain('75.50%')
      expect(container.textContent).toContain('24.50%')
      await unmount(container, root)
    })

    it('sorts rows by descending share regardless of input order', async () => {
      const unsorted: AllocationItem[] = [ITEMS[1], ITEMS[0]]
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={unsorted} />)
      const first = container.querySelector('tbody tr')!
      expect(first.textContent).toContain('ETH')
      await unmount(container, root)
    })
  })

  describe('balance column', () => {
    it('renders the quantity with its symbol under the USD value', async () => {
      const { container, root } = render(
        <AllocationList
          onToggleExclude={noopToggle}
          items={[makeItem({ quantity: '1.5', symbol: 'ETH' })]}
        />,
      )
      const cell = container.querySelector('.allocation-quantity')!
      expect(cell.textContent).toBe('1.5 ETH')
      await unmount(container, root)
    })

    // AUD-973: the API sends full on-chain precision; the table shows a rounded
    // amount and keeps the exact one in the tooltip.
    it('rounds a full-precision quantity and keeps the exact value in the tooltip', async () => {
      const { container, root } = render(
        <AllocationList
          onToggleExclude={noopToggle}
          items={[makeItem({ quantity: '27213.000000000000000000', symbol: 'LIT' })]}
        />,
      )
      const cell = container.querySelector('.allocation-quantity')!
      expect(cell.textContent).toBe('27,213 LIT')
      expect(cell.querySelector('[data-testid="quantity-value"]')?.getAttribute('title')).toBe('27213 LIT')
      await unmount(container, root)
    })

    it('shows "unknown" when quantity is null, never 0', async () => {
      const { container, root } = render(
        <AllocationList onToggleExclude={noopToggle} items={[makeItem({ quantity: null })]} />,
      )
      expect(container.querySelector('.allocation-quantity')!.textContent).toBe('unknown')
      await unmount(container, root)
    })
  })

  describe('asset column', () => {
    it('shows the full name and the ticker symbol separately', async () => {
      const { container, root } = render(
        <AllocationList
          onToggleExclude={noopToggle}
          items={[makeItem({ name: 'Ethereum', symbol: 'ETH' })]}
        />,
      )
      expect(container.querySelector('.allocation-name')!.textContent).toBe('Ethereum')
      expect(container.querySelector('.allocation-symbol')!.textContent).toBe('ETH')
      await unmount(container, root)
    })
  })

  describe('price / 24h column', () => {
    it('shows the current price', async () => {
      const { container, root } = render(
        <AllocationList onToggleExclude={noopToggle} items={[makeItem({ price_usd: '3200.00' })]} />,
      )
      expect(container.querySelector('.allocation-price-value')!.textContent).toBe('$3,200.00')
      await unmount(container, root)
    })

    it('shows a positive 24h change in green with a leading plus sign', async () => {
      const { container, root } = render(
        <AllocationList onToggleExclude={noopToggle} items={[makeItem({ price_change_24h_pct: '2.84' })]} />,
      )
      const change = container.querySelector('.allocation-change')!
      expect(change.textContent).toBe('+2.84%')
      expect(change.className).toContain('text-success')
      await unmount(container, root)
    })

    it('shows a negative 24h change in red without a double sign', async () => {
      const { container, root } = render(
        <AllocationList onToggleExclude={noopToggle} items={[makeItem({ price_change_24h_pct: '-1.24' })]} />,
      )
      const change = container.querySelector('.allocation-change')!
      expect(change.textContent).toBe('-1.24%')
      expect(change.className).toContain('text-danger')
      await unmount(container, root)
    })

    it('shows a dash, not 0.00%, when there is no 24h reference', async () => {
      const { container, root } = render(
        <AllocationList onToggleExclude={noopToggle} items={[makeItem({ price_change_24h_pct: null })]} />,
      )
      const change = container.querySelector('.allocation-change')!
      expect(change.textContent).toBe('—')
      expect(change.className).not.toContain('text-success')
      expect(change.className).not.toContain('text-danger')
      await unmount(container, root)
    })

    it('shows "unpriced" instead of a price when the asset has no usable price', async () => {
      const { container, root } = render(
        <AllocationList
          onToggleExclude={noopToggle}
          items={[makeItem({ value_usd: null, price_usd: null, price_change_24h_pct: null })]}
        />,
      )
      expect(container.querySelector('.allocation-price-value')!.textContent).toBe('unpriced')
      await unmount(container, root)
    })
  })

  describe('unpriced rows', () => {
    const unpriced = makeItem({
      asset_id: 'xyz',
      symbol: 'XYZ',
      value_usd: null,
      percentage: '0',
      quantity: '5.0',
      price_usd: null,
    })

    it('shows the amount plus a muted "unpriced" label instead of a value', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={[unpriced]} />)
      expect(container.querySelector('.allocation-quantity')!.textContent).toBe('5 XYZ')
      expect(container.querySelector('.allocation-value')!.textContent).toBe('unpriced')
      await unmount(container, root)
    })

    it('does not render a percentage for an unpriced row', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={[unpriced]} />)
      expect(container.querySelector('.allocation-pct')).toBeNull()
      await unmount(container, root)
    })

    it('sorts unpriced rows after every priced row', async () => {
      const { container, root } = render(
        <AllocationList onToggleExclude={noopToggle} items={[unpriced, ...ITEMS]} />,
      )
      const rows = container.querySelectorAll('tbody tr')
      expect(rows[rows.length - 1].textContent).toContain('XYZ')
      await unmount(container, root)
    })

    it('keeps unpriced rows in the hidden dust tail rather than the visible head', () => {
      const items = [...dustyPortfolio(10), unpriced]
      const { visible, hidden } = splitAllocations(items)
      expect(visible.some((i) => i.asset_id === 'xyz')).toBe(false)
      expect(hidden.some((i) => i.asset_id === 'xyz')).toBe(true)
    })
  })

  describe('read-status badge', () => {
    // AUD-973: a fresh read is the normal case — only exceptions get a badge.
    it('renders no badge for a current read', async () => {
      const { container, root } = render(
        <AllocationList onToggleExclude={noopToggle} items={[makeItem({ read_status: 'ok' })]} />,
      )
      expect(container.querySelector('[aria-label="Read status: ok"]')).toBeNull()
      expect(container.textContent).not.toContain('Current')
      await unmount(container, root)
    })

    it.each([
      ['stale', 'Stale'],
      ['error', 'Error'],
      ['pending', 'Pending'],
    ] as const)('renders the %s badge as "%s"', async (status, label) => {
      const { container, root } = render(
        <AllocationList onToggleExclude={noopToggle} items={[makeItem({ read_status: status })]} />,
      )
      expect(container.querySelector(`[aria-label="Read status: ${status}"]`)?.textContent).toBe(label)
      await unmount(container, root)
    })
  })

  describe('excluded assets', () => {
    // The table is the portfolio as it currently counts. An excluded asset is
    // not a row with a badge on it — it has left the table for the strip
    // below, which is also the way back (AUD-448).
    it('keeps an excluded item out of the table', async () => {
      const { container, root } = render(
        <AllocationList onToggleExclude={noopToggle} items={[makeItem({ included: false })]} />,
      )
      expect(container.querySelector('table')).toBeNull()
      await unmount(container, root)
    })

    it('offers an excluded item in the strip, where it can be included again', async () => {
      const onToggleExclude = vi.fn().mockResolvedValue(undefined)
      const { container, root } = render(
        <AllocationList
          onToggleExclude={onToggleExclude}
          items={[
            makeItem({ symbol: 'ETH', included: true }),
            makeItem({ symbol: 'OMG', asset_id: 'a-omg', included: false }),
          ]}
        />,
      )
      const spoiler = container.querySelector('.allocation-excluded-strip .allocation-spoiler')
      expect(spoiler?.textContent).toContain('Excluded (1)')

      await act(async () => {
        ;(spoiler as HTMLButtonElement).click()
      })
      const include = container.querySelector('[aria-label="Include OMG"]') as HTMLButtonElement
      expect(include).toBeTruthy()

      await act(async () => {
        include.click()
      })
      expect(onToggleExclude).toHaveBeenCalledWith('a-omg', false)
      await unmount(container, root)
    })

    it('asks its owner to exclude, rather than patching the asset itself', async () => {
      const onToggleExclude = vi.fn().mockResolvedValue(undefined)
      const { container, root } = render(
        <AllocationList onToggleExclude={onToggleExclude} items={[makeItem({ symbol: 'ETH' })]} />,
      )
      await act(async () => {
        ;(container.querySelector('[aria-label="Actions for ETH"]') as HTMLButtonElement).click()
      })
      await act(async () => {
        ;(container.querySelector('[aria-label="Exclude ETH"]') as HTMLButtonElement).click()
      })
      expect(onToggleExclude).toHaveBeenCalledWith('eth', true)
      expect(mockPatchAsset).not.toHaveBeenCalled()
      await unmount(container, root)
    })

    // AUD-535: the founder reported the button missing twice while it sat
    // inside the asset cell — first hover-revealed, then dimmed. AUD-973 moved
    // the action into a ⋯ menu, but the trigger keeps its own headed column,
    // rendered at rest with no hover state needed.
    it('keeps the ⋯ trigger in its own headed column, not a corner of the asset cell', async () => {
      const { container, root } = render(
        <AllocationList onToggleExclude={noopToggle} items={[makeItem({ symbol: 'ETH' })]} />,
      )
      const headers = Array.from(container.querySelectorAll('thead th')).map((th) => th.textContent?.trim())
      expect(headers).toEqual(['Asset', 'Price / 24h', 'Value / Amount', 'Allocation', 'Actions'])

      const trigger = container.querySelector('[aria-label="Actions for ETH"]') as HTMLButtonElement
      expect(trigger.textContent).toBe('⋯')
      expect(trigger.closest('td')?.className).toContain('allocation-actions-cell')
      expect(trigger.closest('.allocation-asset-cell')).toBeNull()
      // The action itself is behind the menu, not inline in every row.
      expect(container.querySelector('[aria-label="Exclude ETH"]')).toBeNull()
      await act(async () => {
        trigger.click()
      })
      expect(container.querySelector('[role="menu"] [aria-label="Exclude ETH"]')?.textContent).toBe(
        'Exclude from total',
      )
      await unmount(container, root)
    })
  })

  describe('search box', () => {
    it('filters rows by symbol, case-insensitively', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      const input = container.querySelector('input[aria-label="Filter allocations"]') as HTMLInputElement
      // Use native setter so React's synthetic onChange fires in jsdom.
      const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      await act(async () => {
        nativeSetter?.call(input, 'usd')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      const rows = container.querySelectorAll('tbody tr')
      expect(rows.length).toBe(1)
      expect(rows[0].textContent).toContain('USDC')
      await unmount(container, root)
    })

    it('names what it counts: unique assets, "filtered of total" only while filtering', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      expect(container.textContent).toContain('2 assets')
      expect(container.textContent).not.toContain('2 of 2')
      const input = container.querySelector('input[aria-label="Filter allocations"]') as HTMLInputElement
      const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      await act(async () => {
        nativeSetter?.call(input, 'usd')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      expect(container.textContent).toContain('1 of 2 assets')
      await unmount(container, root)
    })
  })

  describe('asset emblem', () => {
    it('renders a monogram emblem for every row when no logo is available', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      const emblems = container.querySelectorAll('.asset-emblem-monogram')
      expect(emblems.length).toBe(2)
      expect(emblems[0].textContent).toBe('ETH')
      await unmount(container, root)
    })

    it('renders an image emblem when logo_url is present', async () => {
      const withLogo: AllocationItem[] = [{ ...ITEMS[0], logo_url: 'https://example.test/eth.png' }]
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={withLogo} />)
      const img = container.querySelector('img.asset-emblem') as HTMLImageElement
      expect(img).toBeTruthy()
      expect(img.getAttribute('src')).toBe('https://example.test/eth.png')
      await unmount(container, root)
    })

    it('hides emblems from assistive technology (symbol text carries the name)', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      const emblem = container.querySelector('.asset-emblem')!
      expect(emblem.getAttribute('aria-hidden')).toBe('true')
      await unmount(container, root)
    })

    it('monogram is at most three alphanumeric characters', () => {
      expect(monogram('ETH')).toBe('ETH')
      expect(monogram('1INCH')).toBe('1IN')
      expect(monogram('T')).toBe('T')
      expect(monogram('-')).toBe('?')
    })
  })

  describe('small-share spoiler', () => {
    it('collapses the dust tail behind a toggle', async () => {
      const { container, root } = render(
        <AllocationList onToggleExclude={noopToggle} items={dustyPortfolio(10)} />,
      )
      const toggle = container.querySelector('.allocation-spoiler') as HTMLButtonElement
      expect(toggle).toBeTruthy()
      expect(toggle.getAttribute('aria-expanded')).toBe('false')
      // Floor of 5 visible rows: ETH, USDC and three dust entries.
      expect(container.querySelectorAll('tbody tr').length).toBe(5)
      expect(toggle.textContent).toContain('7 smaller assets')
      await unmount(container, root)
    })

    it('summarises the hidden value and share on the collapsed toggle', async () => {
      const { container, root } = render(
        <AllocationList onToggleExclude={noopToggle} items={dustyPortfolio(10)} />,
      )
      const toggle = container.querySelector('.allocation-spoiler')!
      // 7 hidden dust rows at $10.00 / 0.10% each.
      expect(toggle.textContent).toContain('$70.00')
      expect(toggle.textContent).toContain('0.70%')
      await unmount(container, root)
    })

    it('reveals the hidden rows when the toggle is activated', async () => {
      const { container, root } = render(
        <AllocationList onToggleExclude={noopToggle} items={dustyPortfolio(10)} />,
      )
      const toggle = container.querySelector('.allocation-spoiler') as HTMLButtonElement
      await act(async () => {
        toggle.click()
      })
      expect(container.querySelectorAll('tbody tr').length).toBe(12)
      expect(toggle.getAttribute('aria-expanded')).toBe('true')
      expect(toggle.textContent).toContain('Hide')
      await unmount(container, root)
    })

    it('does not render a spoiler when only a couple of rows would be hidden', async () => {
      const { container, root } = render(
        <AllocationList onToggleExclude={noopToggle} items={dustyPortfolio(4)} />,
      )
      expect(container.querySelector('.allocation-spoiler')).toBeNull()
      expect(container.querySelectorAll('tbody tr').length).toBe(6)
      await unmount(container, root)
    })

    it('caps the collapsed view at twelve rows even when all shares are significant', () => {
      const many: AllocationItem[] = Array.from({ length: 30 }, (_, i) =>
        makeItem({ asset_id: `a-${i}`, symbol: `A${i}`, value_usd: '100.00', percentage: '3.33' }),
      )
      const { visible, hidden } = splitAllocations(many)
      expect(visible.length).toBe(12)
      expect(hidden.length).toBe(18)
    })

    it('keeps a five-row floor when every share is tiny', () => {
      const dust: AllocationItem[] = Array.from({ length: 20 }, (_, i) =>
        makeItem({ asset_id: `d-${i}`, symbol: `D${i}`, value_usd: '1.00', percentage: '0.05' }),
      )
      const { visible, hidden } = splitAllocations(dust)
      expect(visible.length).toBe(5)
      expect(hidden.length).toBe(15)
    })

    it('summarises hidden unpriced rows as zero value without throwing', async () => {
      const items = [
        ...dustyPortfolio(10),
        makeItem({ asset_id: 'xyz', symbol: 'XYZ', value_usd: null, percentage: '0' }),
      ]
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={items} />)
      const toggle = container.querySelector('.allocation-spoiler')!
      expect(toggle.textContent).toContain('8 smaller assets')
      await unmount(container, root)
    })
  })

  describe('accessibility', () => {
    it('table has accessible aria-label', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      expect(container.querySelector('table')!.getAttribute('aria-label')).toBeTruthy()
      await unmount(container, root)
    })

    it('column headers use scope="col"', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      expect(container.querySelectorAll('th[scope="col"]').length).toBeGreaterThanOrEqual(4)
      await unmount(container, root)
    })

    it('percentage cells have aria-label with "percent" text', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      expect(container.querySelectorAll('span[aria-label*="percent"]').length).toBe(2)
      await unmount(container, root)
    })
  })

  describe('inline exclude (AUD-434)', () => {
    it('renders an Exclude button in each row', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      expect(container.querySelector('[aria-label="Actions for ETH"]')).toBeTruthy()
      expect(container.querySelector('[aria-label="Actions for USDC"]')).toBeTruthy()
      await unmount(container, root)
    })

    it('clicking Exclude hands the toggle to its owner', async () => {
      const onToggleExclude = vi.fn().mockResolvedValue(undefined)
      const { container, root } = render(<AllocationList onToggleExclude={onToggleExclude} items={ITEMS} />)
      await act(async () => {
        ;(container.querySelector('[aria-label="Actions for ETH"]') as HTMLButtonElement).click()
      })
      const button = container.querySelector('[aria-label="Exclude ETH"]') as HTMLButtonElement
      await act(async () => {
        button.click()
      })
      expect(onToggleExclude).toHaveBeenCalledWith('eth', true)
      await unmount(container, root)
    })

    it('shows an inline error and keeps the button when the request fails', async () => {
      const onToggleExclude = vi.fn().mockRejectedValue(new Error('network down'))
      const { container, root } = render(<AllocationList onToggleExclude={onToggleExclude} items={ITEMS} />)
      await act(async () => {
        ;(container.querySelector('[aria-label="Actions for ETH"]') as HTMLButtonElement).click()
      })
      const button = container.querySelector('[aria-label="Exclude ETH"]') as HTMLButtonElement
      await act(async () => {
        button.click()
      })
      expect(container.querySelector('[aria-label="Actions for ETH"]')).toBeTruthy()
      expect(container.querySelector('[role="alert"].allocation-row-error')).toBeTruthy()
      await unmount(container, root)
    })
  })

  describe('excluded assets strip (AUD-434)', () => {
    const EXCLUDED_ASSET: AssetItem = {
      id: 'a-dai',
      chain_id: 1,
      kind: 'catalog',
      contract_address: '0x3333333333333333333333333333333333333',
      symbol: 'DAI',
      name: 'Dai',
      decimals: 18,
      excluded: true,
      held: true,
      metadata_source: 'catalog',
      has_metadata_conflict: false,
      created_at: '2026-01-01T00:00:00Z',
    }

    async function flush() {
      for (let i = 0; i < 5; i += 1) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0))
        })
      }
    }

    it('does not render a strip when there are no excluded assets', async () => {
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      await flush()
      expect(container.querySelector('.allocation-excluded-strip')).toBeNull()
      await unmount(container, root)
    })

    it('renders a collapsed "Excluded (N)" toggle when excluded assets exist', async () => {
      mockFetchAssets.mockResolvedValue(makeAssetsResponse([EXCLUDED_ASSET]))
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      await flush()
      const strip = container.querySelector('.allocation-excluded-strip')!
      expect(strip.textContent).toContain('Excluded (1)')
      expect(container.querySelector('.allocation-excluded-list')).toBeNull()
      expect(mockFetchAssets).toHaveBeenCalledWith({ excluded: true, held: true })
      await unmount(container, root)
    })

    it('expands to show an Include button per excluded asset', async () => {
      mockFetchAssets.mockResolvedValue(makeAssetsResponse([EXCLUDED_ASSET]))
      const { container, root } = render(<AllocationList onToggleExclude={noopToggle} items={ITEMS} />)
      await flush()
      const toggle = container.querySelector('.allocation-excluded-strip button') as HTMLButtonElement
      await act(async () => {
        toggle.click()
      })
      expect(container.querySelector('[aria-label="Include DAI"]')).toBeTruthy()
      await unmount(container, root)
    })

    it('clicking Include hands the toggle to its owner', async () => {
      mockFetchAssets.mockResolvedValue(makeAssetsResponse([EXCLUDED_ASSET]))
      const onToggleExclude = vi.fn().mockResolvedValue(undefined)
      const { container, root } = render(<AllocationList onToggleExclude={onToggleExclude} items={ITEMS} />)
      await flush()
      const toggle = container.querySelector('.allocation-excluded-strip button') as HTMLButtonElement
      await act(async () => {
        toggle.click()
      })
      const includeButton = container.querySelector('[aria-label="Include DAI"]') as HTMLButtonElement
      await act(async () => {
        includeButton.click()
      })
      expect(onToggleExclude).toHaveBeenCalledWith('a-dai', false)
      await unmount(container, root)
    })
  })
  // AUD-972: phones get compact rows instead of the five-column table.
  describe('on a phone-width viewport', () => {
    const originalMatchMedia = window.matchMedia

    beforeEach(() => {
      window.matchMedia = ((query: string) => ({
        matches: query === '(max-width: 760px)',
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      })) as unknown as typeof window.matchMedia
    })

    afterEach(() => {
      window.matchMedia = originalMatchMedia
    })

    it('renders name + quantity left and value + 24h change right, no table', async () => {
      const { container, root } = render(<AllocationList items={ITEMS} onToggleExclude={noopToggle} />)
      expect(container.querySelector('table')).toBeNull()
      const rows = container.querySelectorAll('.allocation-mrow')
      expect(rows).toHaveLength(2)
      const left = rows[0].querySelector('.allocation-mrow-left')!.textContent
      const right = rows[0].querySelector('.allocation-mrow-right')!.textContent
      expect(left).toContain('Ethereum')
      expect(left).toContain('1.5 ETH')
      expect(right).toContain('3,456')
      expect(right).toContain('+2.84%')
      await unmount(container, root)
    })

    it('opens the asset on tap with price, share and Exclude', async () => {
      const onToggleExclude = vi.fn(async () => {})
      const { container, root } = render(<AllocationList items={ITEMS} onToggleExclude={onToggleExclude} />)
      const main = container.querySelector('.allocation-mrow-main') as HTMLButtonElement
      expect(main.getAttribute('aria-expanded')).toBe('false')
      expect(container.querySelector('[aria-label="Exclude ETH"]')).toBeNull()

      act(() => main.click())
      expect(main.getAttribute('aria-expanded')).toBe('true')
      const details = container.querySelector('.allocation-mrow-details')!
      expect(details.textContent).toContain('75.50%')
      expect(details.textContent).toContain('2,304')

      await act(async () => {
        ;(container.querySelector('[aria-label="Exclude ETH"]') as HTMLButtonElement).click()
      })
      expect(onToggleExclude).toHaveBeenCalledWith('eth', true)
      await unmount(container, root)
    })
  })
})

import { formatPct } from '../components/AllocationList'
describe('formatPct (AUD-993)', () => {
  it('floors tiny non-zero shares', () => {
    expect(formatPct('0.00')).toBe('0.00%')
    expect(formatPct('0.00', '5.57')).toBe('<0.01%')
    expect(formatPct('0.00', '0')).toBe('0.00%')
    expect(formatPct('0.004')).toBe('<0.01%')
    expect(formatPct('0.01')).toBe('0.01%')
    expect(formatPct('12.50')).toBe('12.50%')
  })
})
