import { describe, it, expect } from 'vitest'
import type { JobRun } from '../api/client'
import { firstRunState } from '../portfolio/firstScan'

const job = (kind: string, status: string) => ({ kind, status }) as unknown as JobRun

describe('firstRunState (AUD-1004)', () => {
  it('is unknown until the wallet count is known', () => {
    expect(firstRunState(undefined, [])).toBe('unknown')
  })

  it('is no-wallets with zero addresses, whatever the jobs say', () => {
    expect(firstRunState(0, [job('discovery', 'running')])).toBe('no-wallets')
  })

  it('is unknown while jobs have not loaded', () => {
    expect(firstRunState(1, undefined)).toBe('unknown')
  })

  it.each([
    ['discovery', 'pending'],
    ['balances', 'running'],
    ['quotes', 'pending'],
    ['valuation', 'running'],
  ])('is scanning while a %s job is %s', (kind, status) => {
    expect(firstRunState(1, [job(kind, status)])).toBe('scanning')
  })

  it('ignores unrelated or finished jobs', () => {
    expect(firstRunState(2, [job('news_refresh', 'running'), job('balances', 'completed')])).toBe('idle')
  })
})
