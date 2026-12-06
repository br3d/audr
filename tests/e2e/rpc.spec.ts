import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'

/**
 * E2E browser journeys for RPC connection and wallet/address management.
 *
 * These tests require:
 * - A running backend with a pre-created owner account.
 * - A running frontend dev server with /api proxy.
 * - A controlled RPC stub that can be configured per test.
 *
 * These tests are intentionally written to fail until the backend integration
 * routes (T028–T030) and the frontend pages (T043–T045) are fully wired up.
 */

const APP_URL = process.env.APP_URL ?? 'http://localhost:5173'
const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? 'correct-horse-battery-staple-42'

async function signIn(page: import('@playwright/test').Page) {
  await page.goto(APP_URL)
  const passwordField = page.getByLabel('Password', { exact: true })
  await passwordField.waitFor()
  await passwordField.fill(OWNER_PASSWORD)
  await page.getByRole('button', { name: /sign in/i }).click()
  await page.waitForURL(/\/(?!$)/, { timeout: 5000 }).catch(() => {
    // some apps stay on the same URL and just change content
  })
}

// Both connection cards collapse to "In use: <source>" plus a change button
// (AUD-440), so a test that needs the RPC form must open it first.
async function openRpcForm(page: Page) {
  await page.getByRole('button', { name: /connections/i }).click()
  await page.getByRole('button', { name: /(use my own|change) rpc endpoint/i }).click()
  await expect(page.getByLabel('RPC URL')).toBeVisible({ timeout: 3000 })
}

test.describe('RPC connection setup', () => {
  test('connections page shows RPC configuration section', async ({ page }) => {
    await signIn(page)
    await page.getByRole('button', { name: /connections/i }).click()
    await expect(page.getByRole('heading', { name: /rpc/i })).toBeVisible({
      timeout: 3000,
    })
  })

  test('connections page names the source actually in use', async ({ page }) => {
    await signIn(page)
    await page.getByRole('button', { name: /connections/i }).click()
    // Nothing is configured on a seeded-but-unconfigured instance, and both
    // integrations still work off keyless defaults — the page must say so
    // rather than imply the data is unavailable (AUD-440).
    await expect(page.getByText(/in use:/i).first()).toBeVisible({ timeout: 3000 })
  })

  test('RPC form discloses data sharing to endpoint', async ({ page }) => {
    await signIn(page)
    await page.getByRole('button', { name: /connections/i }).click()
    // The RPC card must explain what the endpoint sees (other cards carry their own disclosures)
    const rpcCard = page.getByRole('region', { name: /ethereum rpc endpoint/i })
    await expect(rpcCard.getByText(/wallet and contract addresses/i)).toBeVisible()
  })

  test('saving empty RPC URL shows validation error', async ({ page }) => {
    await signIn(page)
    await openRpcForm(page)
    await page.getByRole('button', { name: /save rpc/i }).click()
    await expect(page.getByRole('alert')).toContainText(/required/i)
  })

  test('private host option is available and labeled', async ({ page }) => {
    await signIn(page)
    await openRpcForm(page)
    // The private host checkbox must be clearly labeled
    const checkbox = page.getByRole('checkbox', { name: /private.*host/i })
    await expect(checkbox).toBeVisible()
    await expect(checkbox).not.toBeChecked()
  })

  test('RPC page shows Ethereum-only context', async ({ page }) => {
    await signIn(page)
    await page.getByRole('button', { name: /connections/i }).click()
    // Must not suggest multi-chain support that does not exist
    await expect(page.getByText(/ethereum is the only supported network/i)).toBeVisible()
  })

  test('test connection button is shown when RPC is configured', async ({ page }) => {
    await signIn(page)
    // Configure a (potentially invalid) RPC first
    await openRpcForm(page)
    await page.getByLabel('RPC URL').fill('https://mainnet.example-rpc.invalid')
    await page.getByRole('button', { name: /save rpc/i }).click()

    // After saving, a test-connection button should appear
    await expect(
      page.getByRole('button', { name: /test rpc connection/i }),
    ).toBeVisible({ timeout: 5000 })
  })
})

const VALID_ADDRESS = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'

// Adding an address is a modal opened from the "Add address" toolbar button
// (Folio redesign); the modal's submit button carries the same label.
async function openAddAddress(page: Page) {
  await page.getByRole('button', { name: /wallets/i }).click()
  await page.getByRole('button', { name: 'Add address' }).click()
  await expect(page.getByRole('dialog', { name: /add address/i })).toBeVisible()
}

test.describe('Public address addition', () => {
  test('wallets page shows address addition form', async ({ page }) => {
    await signIn(page)
    await openAddAddress(page)
    await expect(page.getByLabel('Ethereum address')).toBeVisible()
  })

  test('add wallet without proof of ownership wording', async ({ page }) => {
    await signIn(page)
    await page.getByRole('button', { name: /wallets/i }).click()
    // The page must not claim ownership — use "tracked address" wording
    const pageText = await page.textContent('main')
    expect(pageText?.toLowerCase()).not.toContain('your wallet')
    expect(pageText?.toLowerCase()).not.toContain('your address')
    // Should say outright that ownership is not verified
    expect(pageText?.toLowerCase()).toContain('do not imply ownership was verified')
  })

  test('adding an invalid address shows an error', async ({ page }) => {
    await signIn(page)
    await openAddAddress(page)
    await page.getByLabel('Ethereum address').fill('not-a-valid-address')
    await page.getByRole('dialog').getByRole('button', { name: 'Add address' }).click()
    await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible({ timeout: 3000 })
  })

  test('adding a valid public Ethereum address succeeds', async ({ page }) => {
    await signIn(page)
    await openAddAddress(page)
    // Vitalik's public address — no ownership claim implied
    await page.getByLabel('Ethereum address').fill(VALID_ADDRESS)
    await page.getByRole('dialog').getByRole('button', { name: 'Add address' }).click()
    // The modal closes and the address is listed (cards may shorten it, so match a stable prefix)
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 5000 })
    await expect(
      page.getByRole('list', { name: /tracked addresses/i }).getByText(/0xd8dA/i).first(),
    ).toBeVisible({ timeout: 5000 })
  })

  test('refresh balances and discover tokens are separate actions', async ({ page }) => {
    await signIn(page)
    await page.getByRole('button', { name: /wallets/i }).click()
    await expect(page.getByRole('button', { name: /refresh all balances/i })).toBeVisible()
    await expect(page.getByRole('button', { name: /discover tokens \(all\)/i })).toBeVisible()
  })

  test('discover tokens explains that refresh does not find new contracts', async ({
    page,
  }) => {
    await signIn(page)
    await page.getByRole('button', { name: /wallets/i }).click()
    // Needs a tracked address: the explainer sits on the address card. The
    // previous case adds one; add it here too if this test runs on its own.
    const list = page.getByRole('list', { name: /tracked addresses/i })
    if (!(await list.isVisible())) {
      await page.getByRole('button', { name: 'Add address' }).click()
      await page.getByLabel('Ethereum address').fill(VALID_ADDRESS)
      await page.getByRole('dialog').getByRole('button', { name: 'Add address' }).click()
      await expect(list).toBeVisible({ timeout: 5000 })
    }
    // The UI must clarify what refresh vs token search does
    await expect(page.getByText(/refresh re-reads tokens already known/i).first()).toBeVisible({
      timeout: 3000,
    })
  })
})
