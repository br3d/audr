import { test, expect, type Page } from '@playwright/test'

/**
 * E2E browser journeys for portfolio history.
 *
 * AUD-455 removed the standalone History page: the chart, the range switcher
 * and the data-quality notices now live on the dashboard ("Overview"), in the
 * "Portfolio value history" card. That card renders only when the history API
 * returns at least one point, so every case here stubs `/api/v1/history` with a
 * fixed response instead of depending on seeded data (AUD-987).
 *
 * Requires a running backend with an owner account (or an empty database — the
 * helper performs first-run setup) and the SPA served on APP_URL.
 */

const APP_URL = process.env.APP_URL ?? 'http://localhost:5173'
const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? 'correct-horse-battery-staple-42'

type Point = {
  snapshot_id: string | null
  snapshotted_at: string
  total_value_usd: string | null
  quality: 'complete' | 'partial' | 'stale' | 'gaps' | 'unknown'
  included_wallet_count: number
  included_asset_count: number
  has_gap: boolean
  is_canonical: boolean
  is_gap_marker: boolean
}

function point(day: number, over: Partial<Point> = {}): Point {
  return {
    snapshot_id: `snap-${day}`,
    snapshotted_at: `2026-01-${String(day).padStart(2, '0')}T00:00:00Z`,
    total_value_usd: `${5000 + day * 10}.00`,
    quality: 'complete',
    included_wallet_count: 1,
    included_asset_count: 1,
    has_gap: false,
    is_canonical: true,
    is_gap_marker: false,
    ...over,
  }
}

const CLEAN_POINTS: Point[] = [point(10), point(11), point(12)]

async function stubHistory(page: Page, items: Point[]): Promise<{ urls: string[] }> {
  const seen = { urls: [] as string[] }
  await page.route('**/api/v1/history*', async (route) => {
    seen.urls.push(route.request().url())
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        period: '30d',
        items,
        next_cursor: null,
        request_id: 'e2e',
        generated_at: '2026-01-15T00:00:00Z',
      }),
    })
  })
  return seen
}

async function signIn(page: Page) {
  await page.goto(APP_URL)
  const passwordField = page.getByLabel('Password', { exact: true })
  await passwordField.waitFor()
  await passwordField.fill(OWNER_PASSWORD)
  // First run: setup asks to confirm and signs the owner straight in.
  const confirm = page.getByLabel('Confirm password')
  if (await confirm.isVisible()) {
    await confirm.fill(OWNER_PASSWORD)
    await page.getByRole('button', { name: /set up/i }).click()
  } else {
    await page.getByRole('button', { name: /sign in/i }).click()
  }
  await expect(page.getByRole('heading', { name: /overview/i })).toBeVisible({ timeout: 10000 })
}

async function openDashboardHistory(page: Page, items: Point[] = CLEAN_POINTS) {
  const seen = await stubHistory(page, items)
  await signIn(page)
  const section = page.getByRole('region', { name: /portfolio value history/i })
  await expect(section).toBeVisible({ timeout: 10000 })
  return { section, seen }
}

const RANGES = ['1D', '1W', '1M', '3M', '1Y', 'All']

test.describe('Dashboard history — range switcher', () => {
  test('range switcher offers 1D, 1W, 1M, 3M, 1Y and All', async ({ page }) => {
    const { section } = await openDashboardHistory(page)
    const group = section.getByRole('group', { name: /history range/i })
    for (const label of RANGES) {
      await expect(group.getByRole('button', { name: label, exact: true })).toBeVisible()
    }
  })

  test('default selected range is 1M (30d)', async ({ page }) => {
    const { section, seen } = await openDashboardHistory(page)
    await expect(section.getByRole('button', { name: '1M', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(seen.urls.some((u) => new URL(u).searchParams.get('period') === '30d')).toBe(true)
  })

  for (const [label, period] of [
    ['1D', '24h'],
    ['1W', '7d'],
    ['3M', '90d'],
    ['1Y', '1y'],
    ['All', 'all'],
  ] as const) {
    test(`selecting ${label} updates pressed state and requests period=${period}`, async ({
      page,
    }) => {
      const { section, seen } = await openDashboardHistory(page)
      const btn = section.getByRole('button', { name: label, exact: true })
      await btn.click()
      await expect(btn).toHaveAttribute('aria-pressed', 'true')
      await expect(section.getByRole('button', { name: '1M', exact: true })).toHaveAttribute(
        'aria-pressed',
        'false',
      )
      await expect
        .poll(() => seen.urls.some((u) => new URL(u).searchParams.get('period') === period))
        .toBe(true)
    })
  }

  test('range buttons are keyboard focusable', async ({ page }) => {
    const { section } = await openDashboardHistory(page)
    const btn = section.getByRole('button', { name: '1W', exact: true })
    await btn.focus()
    await expect(btn).toBeFocused()
  })
})

test.describe('Dashboard history — no PnL terminology', () => {
  for (const word of ['profit', 'loss', 'pnl']) {
    test(`history card does not contain "${word}"`, async ({ page }) => {
      const { section } = await openDashboardHistory(page)
      const text = (await section.textContent()) ?? ''
      expect(text.toLowerCase()).not.toContain(word)
    })
  }
})

test.describe('Dashboard history — chart and accessible table', () => {
  test('renders the chart image for a non-empty response', async ({ page }) => {
    const { section } = await openDashboardHistory(page)
    await expect(section.getByRole('img', { name: /portfolio value history chart/i })).toBeVisible()
  })

  test('accessible data table is available behind the details toggle', async ({ page }) => {
    const { section } = await openDashboardHistory(page)
    const details = section.locator('details')
    await expect(details).toBeVisible()
    await details.locator('summary').click()
    await expect(section.getByRole('table', { name: /portfolio value history/i })).toBeVisible()
  })

  test('empty response hides the history card instead of drawing a fabricated chart', async ({
    page,
  }) => {
    await stubHistory(page, [])
    await signIn(page)
    await expect(page.getByRole('region', { name: /portfolio value history/i })).toHaveCount(0)
    await expect(page.getByRole('img', { name: /portfolio value history chart/i })).toHaveCount(0)
  })
})

test.describe('Dashboard history — data quality notices', () => {
  test('gaps, stale, incomplete and invalidated points are explained', async ({ page }) => {
    const { section } = await openDashboardHistory(page, [
      point(10),
      point(11, { total_value_usd: null, is_gap_marker: true, quality: 'gaps' }),
      point(12, { quality: 'stale' }),
      point(13, { quality: 'partial' }),
      point(14, { is_canonical: false }),
    ])
    // The explanations live behind the warning badge in the card header.
    await section.getByRole('button', { name: /chart data quality/i }).focus() // focus opens the popover; click would toggle it shut
    const text = ((await section.textContent()) ?? '').toLowerCase()
    expect(text).toContain('gaps')
    expect(text).toContain('stale')
    expect(text).toContain('incomplete')
    expect(text).toContain('invalidated')
    expect(text).not.toContain('profit')
    expect(text).not.toContain('loss')
  })

  test('clean data shows no quality notices', async ({ page }) => {
    const { section } = await openDashboardHistory(page)
    await expect(section.getByText(/marked stale|marked incomplete|invalidated/i)).toHaveCount(0)
  })
})

test.describe('History API contract', () => {
  test('frontend sends ?period= (not ?range=) and renders the entries', async ({ page }) => {
    const { section, seen } = await openDashboardHistory(page)
    expect(seen.urls.length).toBeGreaterThan(0)
    const url = new URL(seen.urls[0])
    expect(url.searchParams.has('period')).toBe(true)
    expect(url.searchParams.has('range')).toBe(false)
    await expect(section.getByRole('img', { name: /portfolio value history chart/i })).toBeVisible()
  })
})

test.describe('Dashboard history — mobile viewport', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('range switcher is visible and usable on mobile', async ({ page }) => {
    const { section } = await openDashboardHistory(page)
    const btn = section.getByRole('button', { name: '1W', exact: true })
    await expect(btn).toBeVisible()
    await btn.click()
    await expect(btn).toHaveAttribute('aria-pressed', 'true')
  })

  test('chart is visible on mobile', async ({ page }) => {
    const { section } = await openDashboardHistory(page)
    await expect(section.getByRole('img', { name: /portfolio value history chart/i })).toBeVisible()
  })
})
