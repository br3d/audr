import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: '../tests/e2e',
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: process.env.APP_URL ?? 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  projects: [
    // auth.spec.ts owns first-run setup and needs the un-setup database, but
    // every other spec also creates the owner when it finds none, and files run
    // alphabetically — so without this dependency accessibility.spec.ts would
    // set the owner up first and the setup journeys would see a sign-in screen
    // (AUD-987).
    {
      name: 'auth',
      testMatch: 'auth.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'chromium',
      testIgnore: 'auth.spec.ts',
      dependencies: ['auth'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
})
