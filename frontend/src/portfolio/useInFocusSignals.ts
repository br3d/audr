import { useMemo, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchAlerts, fetchAllowances, fetchAssets } from '../api/client'
import type { AllocationItem } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { allowanceSignals, marketMoveSignals, orderSignals } from './inFocus'
import type { InFocusSignal } from './inFocus'

const POLL_MS = 60_000
const SMALL_KEY = 'folio-show-small'
const listeners = new Set<() => void>()

/** AUD-995: "Show small positions" — shared by panel, header count and news. */
export function useShowSmall(): [boolean, (v: boolean) => void] {
  const value = useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => localStorage.getItem(SMALL_KEY) === '1',
  )
  return [
    value,
    (v) => {
      localStorage.setItem(SMALL_KEY, v ? '1' : '0')
      listeners.forEach((l) => l())
    },
  ]
}

/**
 * The In focus signal list, shared by the panel and the Dashboard header line
 * (AUD-974) — both call it with the same query keys, so React Query fetches
 * once and the count in the header can never disagree with the panel.
 */
export function useInFocusSignals(allocations: AllocationItem[]): {
  signals: InFocusSignal[]
  failed: string[]
} {
  const alertsQuery = useQuery({
    queryKey: queryKeys.alertsUnread(),
    queryFn: () => fetchAlerts(true),
    refetchInterval: POLL_MS,
  })
  const allowancesQuery = useQuery({
    queryKey: queryKeys.allowancesUnlimited(),
    queryFn: () => fetchAllowances({ unlimitedOnly: true }),
    refetchInterval: POLL_MS,
  })
  // Allowances carry only a token address; held assets give us the ticker.
  // Failing this lookup just means the short address is shown instead.
  const assetsQuery = useQuery({
    queryKey: queryKeys.assetsSymbolLookup(),
    queryFn: () => fetchAssets({ held: true }),
    enabled: (allowancesQuery.data?.allowances.length ?? 0) > 0,
  })

  const [showSmall] = useShowSmall()
  const signals = useMemo(() => {
    const symbols: Record<string, string> = {}
    for (const a of assetsQuery.data?.items ?? []) {
      if (a.contract_address) symbols[a.contract_address.toLowerCase()] = a.symbol
    }
    return orderSignals(
      alertsQuery.data?.alerts ?? [],
      marketMoveSignals(allocations, { includeSmall: showSmall }),
      allowanceSignals(allowancesQuery.data?.allowances ?? [], symbols),
    )
  }, [alertsQuery.data, allowancesQuery.data, assetsQuery.data, allocations, showSmall])

  const failed = [alertsQuery.isError && 'alerts', allowancesQuery.isError && 'allowances'].filter(
    (x): x is string => Boolean(x),
  )
  return { signals, failed }
}
