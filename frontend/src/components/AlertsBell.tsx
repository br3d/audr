import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IconBell } from './Icons'
import { fetchAlerts, markAlertRead, markAllAlertsRead } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { errorMessage } from '../api/errorMessage'

const POLL_INTERVAL_MS = 60_000

const SEVERITY_BADGE: Record<string, string> = {
  critical: 'badge-danger',
  warning: 'badge-warning',
}

function formatCreatedAt(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export default function AlertsBell() {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const queryClient = useQueryClient()

  const { data, error } = useQuery({
    queryKey: queryKeys.alerts(),
    queryFn: () => fetchAlerts(),
    refetchInterval: POLL_INTERVAL_MS,
  })

  useEffect(() => {
    if (!open) return

    function handlePointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const unreadCount = data?.unread_count ?? 0
  const alerts = data?.alerts ?? []

  // Best-effort — a failed mark-read leaves the alert unread, which is the
  // safe side to fail on; the next poll will show accurate state.
  const markReadMutation = useMutation({
    mutationFn: (alertId: string) => markAlertRead(alertId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.alerts() }),
  })
  const markAllMutation = useMutation({
    mutationFn: () => markAllAlertsRead(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.alerts() }),
  })

  return (
    <div className="alerts-bell" ref={rootRef}>
      <button
        type="button"
        className="theme-toggle alerts-bell-button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={unreadCount > 0 ? `${unreadCount} unread alerts` : 'Alerts'}
      >
        <IconBell width={17} height={17} />
        {unreadCount > 0 && (
          <span className="badge badge-danger alerts-bell-badge" aria-hidden="true">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>
      {open && (
        <div className="user-menu-dropdown alerts-bell-dropdown" role="menu">
          <div className="alerts-bell-header">
            <span>Alerts</span>
            {unreadCount > 0 && (
              <button
                type="button"
                className="link-button"
                onClick={() => markAllMutation.mutate()}
                disabled={markAllMutation.isPending}
              >
                Mark all read
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="alert alert-danger">
              {errorMessage(error, 'Failed to load alerts.')}
            </p>
          )}
          {!error && alerts.length === 0 && (
            <p role="note" className="text-muted alerts-bell-empty">
              No alerts yet.
            </p>
          )}
          {alerts.length > 0 && (
            <ul role="list" className="alerts-bell-list">
              {alerts.map((a) => (
                <li key={a.id} className={`alerts-bell-item${a.read_at ? '' : ' alerts-bell-item-unread'}`}>
                  <button
                    type="button"
                    className="alerts-bell-item-button"
                    onClick={() => markReadMutation.mutate(a.id)}
                    disabled={a.read_at !== null}
                    aria-label={a.read_at ? 'Already read' : 'Mark as read'}
                  >
                    <span
                      className={`badge ${SEVERITY_BADGE[a.severity] ?? 'badge-neutral'} alerts-bell-item-severity`}
                    >
                      {a.category.replace('_', ' ')}
                    </span>
                    <span className="alerts-bell-item-summary">
                      {a.asset_symbol && <span className="alerts-bell-item-symbol">{a.asset_symbol}</span>}
                      {a.article_title ?? a.summary}
                    </span>
                    <span className="alerts-bell-item-meta text-secondary">
                      {formatCreatedAt(a.created_at)}
                      {a.article_title && ` · ${a.summary}`}
                    </span>
                  </button>
                  {a.article_url && (
                    <a
                      className="alerts-bell-item-link"
                      href={a.article_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Read article
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
