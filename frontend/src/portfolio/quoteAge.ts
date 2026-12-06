/** "prices 23 min ago" — age of the valuation snapshot's quotes (AUD-997). Null if unknown/unparseable. */
export function formatQuoteAge(iso: string | null | undefined, now: Date = new Date()): string | null {
  if (!iso) return null
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return null
  const mins = Math.max(0, Math.floor((now.getTime() - t.getTime()) / 60000))
  if (mins < 1) return 'prices just now'
  if (mins < 60) return `prices ${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `prices ${hours} h ago`
  return `prices ${Math.floor(hours / 24)} d ago`
}
