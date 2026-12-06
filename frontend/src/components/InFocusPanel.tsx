import { useMutation, useQueryClient } from '@tanstack/react-query'
import { markAlertRead, markAllAlertsRead } from '../api/client'
import type { AllocationItem } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import type { MainPage } from './Layout'
import { IN_FOCUS_MAX_ITEMS, categoryLabel } from '../portfolio/inFocus'
import type { InFocusSignal } from '../portfolio/inFocus'
import { useInFocusSignals, useShowSmall } from '../portfolio/useInFocusSignals'

interface Props {
  allocations: AllocationItem[]
  setPage: (page: MainPage) => void
  /** News page (AUD-985): list every signal, no "+N more". */
  showAll?: boolean
}

/**
 * "In focus" (AUD-947): real signals only — unread news alerts, big 24h
 * moves, unlimited token allowances. No LLM, no placeholder items. Each
 * source degrades on its own: a failed query drops only its own signals.
 */
export default function InFocusPanel({ allocations, setPage, showAll = false }: Props) {
  const queryClient = useQueryClient()
  const { signals, failed } = useInFocusSignals(allocations)
  const [showSmall, setShowSmall] = useShowSmall()

  const markRead = useMutation({
    mutationFn: (id: string) => markAlertRead(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.alerts() }),
  })
  const markAllRead = useMutation({
    mutationFn: () => markAllAlertsRead(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.alerts() }),
  })
  const alertCount = signals.filter((s) => s.kind === 'alert').length

  // AUD-985: the dashboard shows the top few; "+N more" opens the full list
  // at the top of News (it used to go to Events, which lists none of these).
  const shown = showAll ? signals : signals.slice(0, IN_FOCUS_MAX_ITEMS)
  const hidden = signals.length - shown.length

  return (
    <section id="in-focus" aria-label="In focus" className="card infocus mb-20">
      <div className="card-header">
        <div className="card-title">In focus</div>
        {signals.length > 0 && (
          <div className="card-header-actions">
            {alertCount > 1 && (
              <button
                type="button"
                className="link-button"
                disabled={markAllRead.isPending}
                onClick={() => markAllRead.mutate()}
              >
                Mark all read
              </button>
            )}
            <span className="pill risk">
              {signals.length === 1 ? '1 signal' : `${signals.length} signals`}
            </span>
          </div>
        )}
      </div>

      {signals.length === 0 ? (
        <p role="note" className="muted-text">
          Nothing needs your attention right now.
        </p>
      ) : (
        <ul role="list" className="infocus-list">
          {shown.map((s) => (
            <SignalRow
              key={s.key}
              signal={s}
              setPage={setPage}
              onMarkRead={(id) => markRead.mutate(id)}
              marking={markRead.isPending}
            />
          ))}
        </ul>
      )}

      {hidden > 0 && (
        <button type="button" className="link-button infocus-more" onClick={() => setPage('news')}>
          +{hidden} more
        </button>
      )}

      <label className="infocus-small text-secondary">
        <input type="checkbox" checked={showSmall} onChange={(e) => setShowSmall(e.target.checked)} /> Show
        small positions (under $50)
      </label>

      {failed.length > 0 && (
        <p role="note" className="text-muted infocus-partial">
          Couldn’t check {failed.join(' or ')} just now.
        </p>
      )}
    </section>
  )
}

function SignalRow({
  signal,
  setPage,
  onMarkRead,
  marking,
}: {
  signal: InFocusSignal
  setPage: (page: MainPage) => void
  onMarkRead: (id: string) => void
  marking: boolean
}) {
  if (signal.kind === 'alert') {
    const a = signal.alert
    return (
      <li className="infocus-item">
        <div className="infocus-head">
          <span className={`pill ${signal.severity === 'critical' ? 'risk' : 'warn'}`}>
            {signal.severity === 'critical' ? 'Critical' : 'Warning'}
          </span>
          <strong>{a.asset_symbol ?? 'Asset'}</strong>
          <span className="text-secondary">{categoryLabel(a.category)}</span>
        </div>
        {a.article_title &&
          (a.article_url ? (
            <a
              href={a.article_url}
              target="_blank"
              rel="noopener noreferrer"
              className="news-item-title infocus-title"
              title={a.summary ?? undefined}
            >
              {a.article_title}
            </a>
          ) : (
            <span className="news-item-title infocus-title" title={a.summary ?? undefined}>
              {a.article_title}
            </span>
          ))}
        {/* AUD-974: no summary paragraph — a stack of expanded red cards
            crowded out the portfolio; the summary is the title's tooltip. */}
        {!a.article_title && a.summary && <p className="text-secondary infocus-summary">{a.summary}</p>}
        <button type="button" className="link-button" disabled={marking} onClick={() => onMarkRead(a.id)}>
          Mark read
        </button>
      </li>
    )
  }
  return (
    <li className="infocus-item">
      <div className="infocus-head">
        <span className={`pill ${signal.kind === 'allowance' ? 'risk' : 'warn'}`}>
          {signal.kind === 'allowance' ? 'Security' : 'Market'}
        </span>
        {signal.kind === 'allowance' ? (
          <button type="button" className="link-button" onClick={() => setPage('events')}>
            {signal.text}
          </button>
        ) : (
          <span>{signal.text}</span>
        )}
      </div>
    </li>
  )
}
