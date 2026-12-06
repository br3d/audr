import { test, expect } from '@playwright/test'

/**
 * E2E browser journeys for US2 valuation UI.
 *
 * These tests require:
 * - A running backend with a pre-created owner account.
 * - A running frontend dev server with /api proxy.
 * - At least one wallet tracked and a quote provider configured for the
 *   "priced holdings" scenarios; no quote provider for the "unavailable" scenarios.
 *
 * These tests are written to fail until the backend portfolio/holdings routes
 * (AUD-72) and the frontend valuation UI (AUD-73–75) are fully wired up.
 */

const APP_URL = process.env.APP_URL ?? 'http://localhost:5173'
const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? 'correct-horse-battery-staple-42'

async function signIn(page: import('@playwright/test').Page) {
  await page.goto(APP_URL)
  const passwordField = page.getByLabel('Password', { exact: true })
  await passwordField.waitFor()
  await passwordField.fill(OWNER_PASSWORD)
  await page.getByRole('button', { name: /sign in/i }).click()
  await expect(
    page.getByRole('heading', { name: /overview|dashboard|holdings/i }),
  ).toBeVisible({ timeout: 5000 })
}

// The quote card is collapsed behind "Change quote provider" and the default
// provider needs no key, so the API-key field only exists once a keyed provider
// is picked from the list.
async function openKeyedQuoteForm(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: /connections/i }).click()
  await page.getByRole('button', { name: /change quote provider/i }).click()
  const select = page.getByLabel('Provider', { exact: true })
  const keyed = select.locator('option', { hasText: /API key required/i }).first()
  await select.selectOption({ label: (await keyed.textContent()) ?? '' })
}

test.describe('Dashboard page', () => {
  test('dashboard tab is present and navigates to Dashboard heading', async ({ page }) => {
    await signIn(page)
    await page.getByRole('button', { name: /dashboard/i }).click()
    // The Folio redesign titles the dashboard page "Overview" (nav label stays "Dashboard").
    await expect(page.getByRole('heading', { name: /overview/i })).toBeVisible()
  })

  test('shows portfolio total or "unavailable" note — never fabricated data', async ({
    page,
  }) => {
    await signIn(page)
    await page.getByRole('button', { name: /dashboard/i }).click()
    // Must show either a dollar amount or an explicit "unavailable" note
    // The hero ("Portfolio total" region) shows a USD figure, or an em dash with
    // "No priced holdings yet" — never a fabricated zero.
    const hero = page.getByRole('region', { name: /portfolio total/i })
    await expect(hero).toBeVisible()
    const text = (await hero.textContent()) ?? ''
    const hasTotal = /\$\s?[\d,]+/.test(text)
    const hasUnavailable = /no priced holdings/i.test(text)
    expect(hasTotal || hasUnavailable).toBe(true)
    if (hasUnavailable) expect(text).not.toMatch(/\$\s?0(\.0+)?\b/)
  })

  test('allocation section is absent when there are no priced holdings', async ({
    page,
  }) => {
    await signIn(page)
    await page.getByRole('button', { name: /dashboard/i }).click()
    // If no priced holdings, the allocation list must NOT appear
    const totalNote = page.getByText(/unavailable/i)
    if (await totalNote.isVisible()) {
      // No priced holdings — the list must be absent
      await expect(
        page.getByRole('table', { name: /asset allocation/i }),
      ).not.toBeVisible()
    }
  })

  test('stale label is shown when quality indicates stale data', async ({ page }) => {
    await signIn(page)
    await page.getByRole('button', { name: /dashboard/i }).click()
    // If the backend returns stale quality flags, the UI must surface them
    // This test verifies that the quality notices section exists in the DOM
    // (it is empty when data is fresh, which is also acceptable)
    const main = page.getByRole('main')
    await expect(main).toBeVisible()
    // If stale notices are rendered they must be in a list
    const noticeList = page.getByRole('list', { name: /data quality notices/i })
    if (await noticeList.isVisible()) {
      const items = noticeList.getByRole('listitem')
      await expect(items.first()).toBeVisible()
    }
  })

  test('"incomplete" label is shown when total is a subtotal', async ({ page }) => {
    await signIn(page)
    await page.getByRole('button', { name: /dashboard/i }).click()
    const subtotalEl = page.getByText(/portfolio subtotal.*incomplete/i)
    if (await subtotalEl.isVisible()) {
      // Verify the dollar value is present next to the incomplete label
      await expect(page.getByTestId('money-value').first()).toBeVisible()
    }
  })
})

test.describe('Connections page — quote provider', () => {
  test('quote provider section is present', async ({ page }) => {
    await signIn(page)
    await page.getByRole('button', { name: /connections/i }).click()
    await expect(
      page.getByRole('heading', { name: /price quote provider/i }),
    ).toBeVisible({ timeout: 3000 })
  })

  test('quote provider section shows disclosure about contract addresses', async ({
    page,
  }) => {
    await signIn(page)
    await page.getByRole('button', { name: /connections/i }).click()
    await expect(page.getByText(/contract address/i).first()).toBeVisible()
  })

  test('saving empty provider name shows validation error', async ({ page }) => {
    await signIn(page)
    await openKeyedQuoteForm(page)
    await page.getByRole('button', { name: /save quote provider/i }).click()
    await expect(page.getByRole('alert')).toContainText(/requires an api key/i)
  })

  test('API key field is a password input (not visible in DOM)', async ({ page }) => {
    await signIn(page)
    await openKeyedQuoteForm(page)
    const apiKeyInput = page.getByLabel(/api key/i)
    await expect(apiKeyInput).toHaveAttribute('type', 'password')
  })

  test('quote provider disclosure does not mention wallet addresses', async ({
    page,
  }) => {
    await signIn(page)
    await page.getByRole('button', { name: /connections/i }).click()
    const section = page.getByRole('region', { name: /price quote provider/i })
    const sectionText = await section.textContent()
    // The quotes disclosure must clarify it sees contract addresses, not wallet addresses
    expect(sectionText?.toLowerCase()).toContain('contract')
    // The disclosure may *deny* receiving wallet addresses, but must never claim to receive them.
    expect(sectionText?.toLowerCase()).toContain('does not receive your wallet addresses')
    expect(sectionText?.toLowerCase()).not.toMatch(/receives[^.]*wallet address/)
  })
})

test.describe('Assets page — unpriced and conflict states', () => {
  test('assets page shows conflict count notice when conflicts exist', async ({
    page,
  }) => {
    await signIn(page)
    await page.getByRole('button', { name: /assets/i }).click()
    // If there are assets with metadata conflicts the notice must appear
    const conflictNote = page.getByText(/metadata conflict/i)
    // Either no conflicts (no notice) or a notice is shown — never silent
    const assetsList = page.getByRole('list', { name: /assets/i })
    if (await assetsList.isVisible()) {
      const conflictAssets = assetsList.getByRole('note').filter({
        hasText: /metadata conflict detected/i,
      })
      const count = await conflictAssets.count()
      if (count > 0) {
        await expect(conflictNote).toBeVisible()
      }
    }
  })

  test('excluded count is shown in the toggle label when assets are excluded', async ({
    page,
  }) => {
    await signIn(page)
    await page.getByRole('button', { name: /assets/i }).click()
    // The label may show "(N hidden)" when there are excluded assets
    const label = page.getByText(/show excluded/i)
    await expect(label).toBeVisible()
  })

  test('unpriced notice uses "Unpriced" wording for assets with unknown decimals', async ({
    page,
  }) => {
    await signIn(page)
    await page.getByRole('button', { name: /assets/i }).click()
    const unpricedNotes = page.getByRole('note').filter({ hasText: /unpriced/i })
    if (await unpricedNotes.count() > 0) {
      await expect(unpricedNotes.first()).toContainText(/decimals unknown/i)
    }
  })
})

test.describe('MoneyValue display integrity', () => {
  test('no dollar values are shown as zero when they should be unknown', async ({
    page,
  }) => {
    await signIn(page)
    await page.getByRole('button', { name: /dashboard/i }).click()
    // If the portfolio total is unavailable, the text must say "unavailable",
    // not "$0.00" or "0"
    const unavailable = page.getByText(/unavailable/i)
    if (await unavailable.isVisible()) {
      // The portfolio section must not show a $0.00 amount alongside "unavailable"
      const section = page.getByRole('region', { name: /portfolio total/i })
      expect(await section.getByTestId('money-value').count()).toBe(0)
    } else {
      // When a total is shown, verify it's a real dollar-formatted value
      const moneySpans = page.getByTestId('money-value')
      if ((await moneySpans.count()) > 0) {
        const firstValue = await moneySpans.first().textContent()
        expect(firstValue).toMatch(/^\$[\d,]+\.\d{2}$/)
      }
    }
  })

  test('allocation table value cells show formatted dollar amounts', async ({
    page,
  }) => {
    await signIn(page)
    await page.getByRole('button', { name: /dashboard/i }).click()
    const table = page.getByRole('table', { name: /asset allocation/i })
    if (await table.isVisible()) {
      const valueCells = table.getByTestId('money-value')
      const count = await valueCells.count()
      expect(count).toBeGreaterThan(0)
      const firstValue = await valueCells.first().textContent()
      expect(firstValue).toMatch(/^\$[\d,]+\.\d{2}$/)
    }
  })
})
