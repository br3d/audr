import type { ClipboardEvent } from 'react'
import { Decimal } from 'decimal.js'

/**
 * AUD-973: token quantities arrive at full on-chain precision
 * (`27213.000000000000000000`), which is noise for day-to-day reading. Show a
 * scale-aware rounding instead; the exact value stays in the tooltip and is
 * what lands on the clipboard when the amount is copied.
 */

/** Below this a non-zero amount is shown as `<0.0001`, never as a misleading 0. */
const DUST_THRESHOLD = new Decimal('0.0001')
/** Significant digits kept for amounts below 1. */
const SMALL_SIG_DIGITS = 4

function groupThousands(fixed: string): string {
  const [intPart, fracPart] = fixed.split('.')
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return fracPart ? `${grouped}.${fracPart}` : grouped
}

/**
 * Human-readable quantity. Rounds toward zero so a balance is never shown as
 * more than the wallet actually holds; trailing zeros are dropped.
 *
 * - `>= 1000` — at most 2 decimals (`27,213`, `1,234.56`)
 * - `>= 1` — at most 4 decimals (`1.5`, `12.3456`)
 * - `< 1` — 4 significant digits (`0.01234`, `0.0001234`)
 * - non-zero below `0.0001` — `<0.0001`
 */
export function formatQuantity(value: string): string {
  const d = new Decimal(value)
  if (d.isZero()) return '0'
  const abs = d.abs()
  const sign = d.isNegative() ? '-' : ''
  if (abs.lessThan(DUST_THRESHOLD)) return `${sign}<${DUST_THRESHOLD.toFixed()}`

  let rounded: Decimal
  if (abs.greaterThanOrEqualTo(1000)) {
    rounded = abs.toDecimalPlaces(2, Decimal.ROUND_DOWN)
  } else if (abs.greaterThanOrEqualTo(1)) {
    rounded = abs.toDecimalPlaces(4, Decimal.ROUND_DOWN)
  } else {
    rounded = abs.toSignificantDigits(SMALL_SIG_DIGITS, Decimal.ROUND_DOWN)
  }
  // Decimal#toFixed() with no argument prints plain notation without trailing zeros.
  return `${sign}${groupThousands(rounded.toFixed())}`
}

/** The exact quantity, without the trailing zeros the API pads it with. */
export function fullQuantity(value: string): string {
  return new Decimal(value).toFixed()
}

interface Props {
  value: string
  symbol: string
}

export default function QuantityValue({ value, symbol }: Props) {
  const full = `${fullQuantity(value)} ${symbol}`

  function handleCopy(e: ClipboardEvent<HTMLSpanElement>) {
    e.clipboardData.setData('text/plain', full)
    e.preventDefault()
  }

  return (
    <span data-testid="quantity-value" title={full} data-full-value={fullQuantity(value)} onCopy={handleCopy}>
      {formatQuantity(value)} {symbol}
    </span>
  )
}
