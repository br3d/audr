import { describe, it, expect } from 'vitest'
import { formatQuoteAge } from '../portfolio/quoteAge'

describe('formatQuoteAge (AUD-997)', () => {
  const now = new Date('2026-12-06T12:00:00Z')
  it('formats ages', () => {
    expect(formatQuoteAge('2026-12-06T11:59:50Z', now)).toBe('prices just now')
    expect(formatQuoteAge('2026-12-06T11:37:00Z', now)).toBe('prices 23 min ago')
    expect(formatQuoteAge('2026-12-06T09:00:00Z', now)).toBe('prices 3 h ago')
    expect(formatQuoteAge('2026-12-04T12:00:00Z', now)).toBe('prices 2 d ago')
  })
  it('is null when unknown, never page-load time', () => {
    expect(formatQuoteAge(null, now)).toBeNull()
    expect(formatQuoteAge('garbage', now)).toBeNull()
  })
})
