import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it } from 'vitest'
import { useShowSmall } from '../portfolio/useInFocusSignals'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function mount() {
  const out: { cur: ReturnType<typeof useShowSmall> | null } = { cur: null }
  const Probe = () => {
    out.cur = useShowSmall()
    return null
  }
  act(() => createRoot(document.createElement('div')).render(createElement(Probe)))
  return out
}

describe('useShowSmall (AUD-995)', () => {
  beforeEach(() => localStorage.clear())
  it('is off by default, toggles, persists, and syncs across instances', () => {
    const a = mount()
    const b = mount()
    expect(a.cur![0]).toBe(false)
    act(() => a.cur![1](true))
    expect(b.cur![0]).toBe(true)
    expect(localStorage.getItem('folio-show-small')).toBe('1')
    act(() => b.cur![1](false))
    expect(a.cur![0]).toBe(false)
  })
})
