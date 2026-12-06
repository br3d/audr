import { describe, it, expect } from 'vitest'
import { formatCheckedAt } from '../pages/ConnectionsPage'

describe('formatCheckedAt (AUD-993)', () => {
  const now = new Date('2026-11-20T12:00:00Z')
  it('is relative for recent checks', () => {
    expect(formatCheckedAt('2026-11-20T11:59:30Z', now)).toBe('just now')
    expect(formatCheckedAt('2026-11-20T11:30:00Z', now)).toBe('30 min ago')
    expect(formatCheckedAt('2026-11-20T07:00:00Z', now)).toBe('5 h ago')
    expect(formatCheckedAt('2026-11-17T12:00:00Z', now)).toBe('3 d ago')
  })
  it('is a date beyond a week', () => {
    expect(formatCheckedAt('2026-10-01T12:00:00Z', now)).toContain('Oct')
  })
})
