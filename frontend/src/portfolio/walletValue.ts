import { Decimal } from 'decimal.js'
import type { Holding } from '../api/client'

export interface WalletValue {
  /** Sum of priced, included holdings; null when the wallet has no priced holdings at all. */
  valueUsd: string | null
  /** At least one included, non-zero holding has no USD value — the sum is a lower bound. */
  partial: boolean
  /** Most recent successful balance read across this wallet's holdings. */
  updatedAt: string | null
}

function isZero(quantity: string | null): boolean {
  if (quantity === null) return false
  try {
    return new Decimal(quantity).isZero()
  } catch {
    return false
  }
}

/**
 * AUD-975: a wallet card's value, derived from the portfolio snapshot's
 * per-wallet holdings — the same numbers the dashboard total is built from,
 * so the cards add up to the headline figure (excluded assets stay out).
 */
export function walletValues(holdings: Holding[]): Map<string, WalletValue> {
  const acc = new Map<string, { sum: Decimal; priced: boolean; partial: boolean; updatedAt: string | null }>()
  for (const h of holdings) {
    let entry = acc.get(h.wallet_id)
    if (!entry) {
      entry = { sum: new Decimal(0), priced: false, partial: false, updatedAt: null }
      acc.set(h.wallet_id, entry)
    }
    const seen = h.last_success_at ?? h.observed_at
    if (seen && (entry.updatedAt === null || new Date(seen) > new Date(entry.updatedAt))) {
      entry.updatedAt = seen
    }
    if (!h.included) continue
    if (h.value_usd !== null) {
      entry.sum = entry.sum.plus(h.value_usd)
      entry.priced = true
    } else if (!isZero(h.quantity)) {
      entry.partial = true
    }
  }
  const out = new Map<string, WalletValue>()
  for (const [id, e] of acc) {
    out.set(id, { valueUsd: e.priced ? e.sum.toFixed(2) : null, partial: e.partial, updatedAt: e.updatedAt })
  }
  return out
}
