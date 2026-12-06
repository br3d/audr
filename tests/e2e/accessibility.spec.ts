import { test, expect, type Page } from '@playwright/test'

/**
 * Accessibility checks shared across the four owner journeys — auth,
 * valuation, history, operations (AUD-107 T094 / AUD-373).
 *
 * Four concerns, each exercised across all four journeys where applicable:
 *   1. Keyboard navigation — every control reachable and operable without a mouse.
 *   2. Text alternatives for charts — the allocation and history charts must expose
 *      an accessible data table, and must never render a fabricated chart when
 *      there is no priced data.
 *   3. English-only content — no other-script text leaks into the UI.
 *   4. Layouts at 390px (mobile) and 1440px (desktop).
 *
 * Requires a running backend with an empty (un-setup) database and the
 * frontend dev server, with the /api proxy wired to the backend — same
 * precondition as the other tests/e2e specs. Valuation and history data are
 * mocked via page.route so the chart assertions do not depend on real wallet
 * scans or quote providers.
 */

const APP_URL = process.env.APP_URL ?? 'http://localhost:5173'
const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? 'correct-horse-battery-staple-42'

// Cyrillic, Greek, Hebrew, Arabic, Hiragana/Katakana, CJK, Hangul — any of
// these appearing in visible UI text means the "English-only" rule (frontend
// Development Rule 5) has been violated. Ordinary English typography (em
// dashes, ellipses, curly quotes, currency symbols) is outside these ranges.
const FOREIGN_SCRIPT =
  /[Ͱ-ϿЀ-ӿ֐-׿؀-ۿ぀-ヿ㐀-鿿가-힣]/

function assertEnglishOnly(text: string | null, where: string): void {
  expect(text, `${where} must contain only English text`).not.toMatch(FOREIGN_SCRIPT)
}

async function ensureSignedIn(page: Page): Promise<void> {
  await page.goto(APP_URL)
  const heading = page.getByRole('heading').first()
  await heading.waitFor()
  const text = (await heading.textContent()) ?? ''
  if (/set up/i.test(text)) {
    await page.getByLabel('Password', { exact: true }).fill(OWNER_PASSWORD)
    await page.getByLabel('Confirm password').fill(OWNER_PASSWORD)
    await page.getByRole('button', { name: /set up/i }).click()
    await page.waitForSelector('[role="navigation"]', { state: 'attached', timeout: 5000 })
  } else if (/sign in/i.test(text)) {
    await page.getByLabel('Password', { exact: true }).fill(OWNER_PASSWORD)
    await page.getByRole('button', { name: /sign in/i }).click()
    await page.waitForSelector('[role="navigation"]', { state: 'attached', timeout: 5000 })
  }
}

async function goToPage(page: Page, label: string): Promise<void> {
  // At phone width the sidebar is an off-canvas drawer behind the topbar menu button (AUD-972).
  const openNav = page.getByRole('button', { name: 'Open navigation' })
  if (await openNav.isVisible()) await openNav.click()
  await page.getByRole('button', { name: label, exact: true }).click()
}

const MOCK_ALLOCATION_PORTFOLIO = {
  snapshot_id: 'snap-a11y-1',
  membership_revision: '1',
  valuation_time: '2026-01-15T00:00:00Z',
  currency: 'USD',
  priced_subtotal_usd: null,
  total_usd: '12345.67' as string | null,
  quality: {
    incomplete: false,
    stale_balances: false,
    stale_prices: false,
    mixed_observation_times: false,
    discovery_overdue: false,
    verification_pending: false,
    invalidated: false,
  },
  balance_block: 1,
  balance_block_time: '2026-01-15T00:00:00Z',
  balance_observed_at: '2026-01-15T00:00:00Z',
  discovery_completed_at: '2026-01-15T00:00:00Z',
  holdings: [
    {
      wallet_id: 'w-a11y-1',
      asset_id: 'asset-a11y-eth',
      contract_address: null,
      is_native: true,
      raw_balance: '1000000000000000000',
      decimals: 18,
      quantity: '1',
      price_usd: '12345.67',
      value_usd: '12345.67',
      included: true,
      metadata_source: 'catalog',
      read_status: 'ok',
      block_time: '2026-01-15T00:00:00Z',
      observed_at: '2026-01-15T00:00:00Z',
      last_success_at: '2026-01-15T00:00:00Z',
    },
  ],
  allocations: [
    {
      asset_id: 'asset-a11y-eth',
      symbol: 'ETH',
      name: 'Ether',
      value_usd: '12345.67',
      percentage: '100.00',
      quantity: '1',
      price_usd: '12345.67',
      price_change_24h_pct: null,
      wallet_count: 1,
      read_status: 'ok',
      included: true,
    },
  ],
  stale_contribution_usd: null,
  request_id: 'req-a11y-1',
  generated_at: '2026-01-15T00:00:00Z',
}

const MOCK_EMPTY_PORTFOLIO = {
  ...MOCK_ALLOCATION_PORTFOLIO,
  total_usd: null,
  holdings: [],
  allocations: [],
}

const MOCK_HISTORY_ENTRIES = [
  {
    snapshot_id: 'hist-a11y-1',
    snapshotted_at: '2026-01-13T00:00:00Z',
    total_value_usd: '11000.00',
    quality: 'complete' as const,
    included_wallet_count: 1,
    included_asset_count: 1,
    has_gap: false,
    is_canonical: true,
    is_gap_marker: false,
  },
  {
    snapshot_id: 'hist-a11y-2',
    snapshotted_at: '2026-01-14T00:00:00Z',
    total_value_usd: '11800.00',
    quality: 'complete' as const,
    included_wallet_count: 1,
    included_asset_count: 1,
    has_gap: false,
    is_canonical: true,
    is_gap_marker: false,
  },
  {
    snapshot_id: 'hist-a11y-3',
    snapshotted_at: '2026-01-15T00:00:00Z',
    total_value_usd: '12345.67',
    quality: 'complete' as const,
    included_wallet_count: 1,
    included_asset_count: 1,
    has_gap: false,
    is_canonical: true,
    is_gap_marker: false,
  },
]

async function mockHistory(page: Page, entries: typeof MOCK_HISTORY_ENTRIES): Promise<void> {
  await page.route('**/api/v1/history*', async (route) => {
    const period = new URL(route.request().url()).searchParams.get('period') ?? '30d'
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        period,
        items: entries,
        next_cursor: null,
        request_id: 'req-a11y-history',
        generated_at: '2026-01-15T00:00:00Z',
      }),
    })
  })
}

async function mockPortfolio(
  page: Page,
  portfolio: typeof MOCK_ALLOCATION_PORTFOLIO,
): Promise<void> {
  await page.route('**/api/v1/portfolio*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(portfolio),
    })
  })
  await page.route('**/api/v1/events*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ total: 0, limit: 7, offset: 0, events: [] }),
    })
  })
  await page.route('**/api/v1/assets/*/news*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ asset_id: 'asset-a11y-eth', total: 0, limit: 5, offset: 0, news: [] }),
    })
  })
}

// ---------------------------------------------------------------------------
// 1. Keyboard navigation — no mouse required
// ---------------------------------------------------------------------------

test.describe('Keyboard navigation — all journeys', () => {
  test('auth journey: Tab order reaches the submit button without a mouse', async ({ page }) => {
    await page.goto(APP_URL)
    const heading = page.getByRole('heading').first()
    await heading.waitFor()
    const isSetup = /set up/i.test((await heading.textContent()) ?? '')

    await page.keyboard.press('Tab')
    await expect(page.getByLabel('Password', { exact: true })).toBeFocused()

    if (isSetup) {
      await page.keyboard.press('Tab')
      await expect(page.getByLabel('Confirm password')).toBeFocused()
    }

    await page.keyboard.press('Tab')
    await expect(
      page.getByRole('button', { name: isSetup ? /set up/i : /sign in/i }),
    ).toBeFocused()
  })

  test('valuation journey: sidebar nav and history range switcher are keyboard operable', async ({
    page,
  }) => {
    await mockPortfolio(page, MOCK_ALLOCATION_PORTFOLIO)
    await mockHistory(page, MOCK_HISTORY_ENTRIES)
    await ensureSignedIn(page)

    // History lives on the dashboard since AUD-455, so the nav hop is Wallets and back.
    const walletsNav = page.getByRole('button', { name: 'Wallets', exact: true })
    await walletsNav.focus()
    await expect(walletsNav).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: /^wallets$/i })).toBeVisible()

    const dashboardNav = page.getByRole('button', { name: 'Dashboard', exact: true })
    await dashboardNav.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: /overview/i, level: 1 })).toBeVisible()

    const weekButton = page
      .getByRole('group', { name: /history range/i })
      .getByRole('button', { name: '1W' })
    await weekButton.focus()
    await expect(weekButton).toBeFocused()
    await expect(weekButton).toHaveAttribute('aria-pressed', 'false') // default range is 1M
    await page.keyboard.press('Enter')
    await expect(weekButton).toHaveAttribute('aria-pressed', 'true')
  })

  test('history journey: range tabs are reachable and operable by keyboard', async ({ page }) => {
    await mockHistory(page, MOCK_HISTORY_ENTRIES)
    await ensureSignedIn(page)

    const rangeGroup = page.getByRole('group', { name: /history range/i })
    const dayTab = rangeGroup.getByRole('button', { name: '1D', exact: true })
    await dayTab.focus()
    await expect(dayTab).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(dayTab).toHaveAttribute('aria-pressed', 'true')
  })

  test('operations journey: schedule controls are reachable and operable by keyboard', async ({
    page,
  }) => {
    await ensureSignedIn(page)
    await goToPage(page, 'Schedules')
    await expect(page.getByRole('heading', { name: /schedules/i })).toBeVisible()

    const balancesToggle = page.getByLabel(/enable balance scans/i)
    await balancesToggle.focus()
    await expect(balancesToggle).toBeFocused()
    await page.keyboard.press('Space')
    await expect(balancesToggle).not.toBeChecked()

    await page.keyboard.press('Space')
    await expect(balancesToggle).toBeChecked()

    const intervalInput = page.getByLabel(/interval — currently/i).first()
    await intervalInput.focus()
    await expect(intervalInput).toBeFocused()
  })
})

// ---------------------------------------------------------------------------
// 2. Text alternatives for charts
// ---------------------------------------------------------------------------

test.describe('Text alternatives for charts', () => {
  test('valuation: allocation is presented as an accessible data table', async ({
    page,
  }) => {
    await mockPortfolio(page, MOCK_ALLOCATION_PORTFOLIO)
    await mockHistory(page, MOCK_HISTORY_ENTRIES)
    await ensureSignedIn(page)

    const table = page.getByRole('table', { name: /asset allocation/i })
    await expect(table).toBeVisible()
    await expect(table.getByRole('cell', { name: /ETH/ }).first()).toBeVisible()
  })

  test('valuation: no priced holdings → explanatory note, never a fabricated chart', async ({
    page,
  }) => {
    await mockPortfolio(page, MOCK_EMPTY_PORTFOLIO)
    await mockHistory(page, [])
    await ensureSignedIn(page)

    await expect(page.getByRole('table', { name: /asset allocation/i })).not.toBeVisible()
    await expect(page.getByText(/no holdings found/i)).toBeVisible()
  })

  test('history: portfolio value chart has an accessible data table alternative', async ({
    page,
  }) => {
    await mockHistory(page, MOCK_HISTORY_ENTRIES)
    await ensureSignedIn(page)

    const chart = page.getByRole('img', { name: /portfolio value history chart/i })
    await expect(chart).toBeVisible()

    const summary = page.locator('summary', { hasText: /accessible data table/i })
    await summary.focus()
    await page.keyboard.press('Enter')
    const table = page.getByRole('table', { name: /portfolio value history/i })
    await expect(table).toBeVisible()
    await expect(table.getByRole('columnheader', { name: /total \(usd\)/i })).toBeVisible()
  })

  test('history: no data renders an explanatory empty state, never a blank chart', async ({
    page,
  }) => {
    await mockHistory(page, [])
    await ensureSignedIn(page)

    // With no points the dashboard drops the history card instead of drawing an empty chart.
    await expect(page.getByRole('img', { name: /portfolio value history chart/i })).not.toBeVisible()
    await expect(page.getByRole('region', { name: /portfolio value history/i })).toHaveCount(0)
  })
})

// ---------------------------------------------------------------------------
// 3. English-only content
// ---------------------------------------------------------------------------

test.describe('English-only content — all journeys', () => {
  test('auth journey entry screen is English-only', async ({ page }) => {
    await page.goto(APP_URL)
    await page.getByRole('heading').first().waitFor()
    assertEnglishOnly(await page.locator('body').innerText(), 'the auth entry screen')
  })

  test('valuation journey (Dashboard) is English-only', async ({ page }) => {
    await mockPortfolio(page, MOCK_ALLOCATION_PORTFOLIO)
    await mockHistory(page, MOCK_HISTORY_ENTRIES)
    await ensureSignedIn(page)
    assertEnglishOnly(await page.locator('main').innerText(), 'the Dashboard page')
  })

  test('history journey (dashboard history card) is English-only', async ({ page }) => {
    await mockHistory(page, MOCK_HISTORY_ENTRIES)
    await ensureSignedIn(page)
    const section = page.getByRole('region', { name: /portfolio value history/i })
    await expect(section).toBeVisible()
    assertEnglishOnly(await section.innerText(), 'the dashboard history card')
  })

  test('operations journey pages (Schedules, Status, Account & Data) are English-only', async ({
    page,
  }) => {
    await ensureSignedIn(page)

    await goToPage(page, 'Schedules')
    assertEnglishOnly(await page.locator('main').innerText(), 'the Schedules page')

    await goToPage(page, 'Status')
    assertEnglishOnly(await page.locator('main').innerText(), 'the Status page')

    await goToPage(page, 'Account & Data')
    assertEnglishOnly(await page.locator('main').innerText(), 'the Account & Data page')
  })
})

// ---------------------------------------------------------------------------
// 4. Layouts at 390px and 1440px
// ---------------------------------------------------------------------------

const VIEWPORTS = [
  { name: '390px (mobile)', width: 390, height: 844 },
  { name: '1440px (desktop)', width: 1440, height: 900 },
] as const

for (const viewport of VIEWPORTS) {
  test.describe(`Layouts — ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } })

    test('auth journey entry screen renders its heading and submit button', async ({ page }) => {
      await page.goto(APP_URL)
      const heading = page.getByRole('heading').first()
      await expect(heading).toBeVisible()
      const isSetup = /set up/i.test((await heading.textContent()) ?? '')
      await expect(
        page.getByRole('button', { name: isSetup ? /set up/i : /sign in/i }),
      ).toBeVisible()
    })

    test('valuation journey (Dashboard) renders the total and allocation list', async ({
      page,
    }) => {
      await mockPortfolio(page, MOCK_ALLOCATION_PORTFOLIO)
      await mockHistory(page, MOCK_HISTORY_ENTRIES)
      await ensureSignedIn(page)
      await expect(page.getByRole('heading', { name: /overview/i, level: 1 })).toBeVisible()
      // Desktop renders the allocation as a table; phones get the same rows as a list.
      await expect(
        viewport.width < 700
          ? page.getByRole('list', { name: /asset allocation/i })
          : page.getByRole('table', { name: /asset allocation/i }),
      ).toBeVisible()
    })

    test('history journey renders the chart or its empty state', async ({ page }) => {
      await mockHistory(page, MOCK_HISTORY_ENTRIES)
      await ensureSignedIn(page)
      await expect(page.getByRole('region', { name: /portfolio value history/i })).toBeVisible()
      await expect(page.getByRole('img', { name: /portfolio value history chart/i })).toBeVisible()
    })

    test('operations journey (Schedules) renders its form sections', async ({ page }) => {
      await ensureSignedIn(page)
      await goToPage(page, 'Schedules')
      await expect(page.getByRole('heading', { name: /schedules/i })).toBeVisible()
      await expect(
        page.getByRole('button', { name: /save schedule settings/i }),
      ).toBeVisible()
    })
  })
}
