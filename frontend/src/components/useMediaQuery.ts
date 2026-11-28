import { useEffect, useState } from 'react'

/** AUD-972: the phone breakpoint, shared with `@media (max-width: 760px)` in folio.css. */
export const MOBILE_QUERY = '(max-width: 760px)'

function matches(query: string): boolean {
  // jsdom (tests) and very old browsers have no matchMedia: treat as desktop.
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(query).matches
    : false
}

/** True while `query` matches; re-renders when the viewport crosses it. */
export function useMediaQuery(query: string): boolean {
  const [value, setValue] = useState(() => matches(query))

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia(query)
    const onChange = () => setValue(mql.matches)
    onChange()
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [query])

  return value
}
