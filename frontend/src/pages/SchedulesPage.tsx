import { useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  fetchSettings,
  patchSettings,
  fetchNewsAnalysisSetting,
  patchNewsAnalysisSetting,
  fetchIntegrations,
} from '../api/client'
import type { SettingsResponse, NewsAnalysisSetting } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { errorMessage } from '../api/errorMessage'

function costWarning(intervalSeconds: number, kind: 'balances' | 'discovery' | 'quotes'): string | null {
  const perDay = Math.floor(86400 / intervalSeconds)
  if (kind === 'quotes' && intervalSeconds < 300) {
    return `Fetching quotes every ${intervalSeconds}s runs ~${perDay} requests/day. Free-tier providers cap at 50–100 req/day. Consider 300s or longer.`
  }
  if (kind === 'balances' && intervalSeconds < 60) {
    return `Scanning balances every ${intervalSeconds}s makes ~${perDay} RPC calls/day. This may exhaust free RPC quotas quickly.`
  }
  if (kind === 'discovery' && intervalSeconds < 3600) {
    return `Discovery every ${intervalSeconds}s is aggressive. 1h or longer is recommended.`
  }
  return null
}

function freshnessLabel(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h`
  return `${Math.round(seconds / 86400)}d`
}

interface ScheduleCardProps {
  id: string
  label: string
  kind: 'balances' | 'discovery' | 'quotes'
  intervalSeconds: number
  enabled: boolean
  nextDueAt?: string | null
  onChange: (intervalSeconds: number, enabled: boolean) => void
  disabled: boolean
}

function ScheduleCard({
  id,
  label,
  kind,
  intervalSeconds,
  enabled,
  nextDueAt,
  onChange,
  disabled,
}: ScheduleCardProps) {
  const warning = costWarning(intervalSeconds, kind)

  return (
    <div className="schedule-card">
      <div className="schedule-card-header">
        <span className="schedule-name">{label}</span>
        <label className="toggle-row" style={{ cursor: 'pointer' }}>
          <input
            id={`${id}-enabled`}
            type="checkbox"
            className="checkbox-folio"
            checked={enabled}
            disabled={disabled}
            onChange={(e) => onChange(intervalSeconds, e.target.checked)}
            aria-label={`Enable ${label}`}
          />
          <span className="toggle-label">{enabled ? 'Enabled' : 'Disabled'}</span>
        </label>
      </div>

      {enabled && (
        <div className="schedule-fields">
          <div className="form-group">
            <label htmlFor={`${id}-interval`} className="form-label">
              Interval — currently <strong>{freshnessLabel(intervalSeconds)}</strong>
            </label>
            <input
              id={`${id}-interval`}
              type="number"
              className="input-folio"
              min={30}
              max={86400}
              step={30}
              value={intervalSeconds}
              disabled={disabled}
              style={{ maxWidth: 160 }}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10)
                if (!isNaN(v) && v >= 30) onChange(v, enabled)
              }}
              aria-describedby={warning ? `${id}-warning` : undefined}
            />
            {warning && (
              <p id={`${id}-warning`} role="note" className="alert alert-warning mt-8">
                {warning}
              </p>
            )}
          </div>
        </div>
      )}

      {nextDueAt && (
        <p className="muted-text mt-8">
          Next run:{' '}
          {new Date(nextDueAt).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          })}
        </p>
      )}
    </div>
  )
}

function usageProjection(settings: SettingsResponse): string {
  const balance = settings.schedules?.balances
  const discovery = settings.schedules?.discovery
  const quotes = settings.schedules?.quotes

  const parts: string[] = []
  if (balance?.enabled && balance.interval_seconds) {
    const perDay = Math.round(86400 / balance.interval_seconds)
    parts.push(`~${perDay} balance scans/day`)
  }
  if (discovery?.enabled && discovery.interval_seconds) {
    const perDay = Math.round(86400 / discovery.interval_seconds)
    parts.push(`~${perDay} discovery runs/day`)
  }
  if (quotes?.enabled && quotes.interval_seconds) {
    const perDay = Math.round(86400 / quotes.interval_seconds)
    parts.push(`~${perDay} quote fetches/day`)
  }
  return parts.length ? parts.join(' · ') : 'No schedules enabled.'
}

interface NewsAnalysisDraft {
  enabled: boolean
  importance_threshold: number
}

function NewsAnalysisCard() {
  const queryClient = useQueryClient()

  const { data, error, isLoading } = useQuery({
    queryKey: queryKeys.newsAnalysisSetting(),
    queryFn: fetchNewsAnalysisSetting,
  })

  // Only used to render the "enabled but no key configured" warning — the
  // LLM key itself is managed on the Connections page.
  const { data: integrations } = useQuery({
    queryKey: queryKeys.integrations(),
    queryFn: fetchIntegrations,
  })
  const llmEntry = integrations?.items.find((i) => i.kind === 'llm')
  const llmConfigured = llmEntry?.configured ?? false
  const llmName = llmConfigured ? (llmEntry?.host_label ?? llmEntry?.provider ?? null) : null

  const [draft, setDraft] = useState<NewsAnalysisDraft | null>(null)
  const current: NewsAnalysisDraft | null =
    draft ?? (data ? { enabled: data.enabled, importance_threshold: data.importance_threshold } : null)

  const saveMutation = useMutation({
    mutationFn: () =>
      patchNewsAnalysisSetting({
        enabled: current!.enabled,
        importance_threshold: current!.importance_threshold,
        expected_revision: (data as NewsAnalysisSetting).revision,
      }),
    onSuccess: () => {
      setDraft(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.newsAnalysisSetting() })
    },
  })

  function update(next: Partial<NewsAnalysisDraft>) {
    if (!current) return
    setDraft({ ...current, ...next })
    saveMutation.reset()
  }

  if (isLoading) return <p aria-busy="true">Loading smart analysis settings…</p>

  if (error) {
    return (
      <p role="alert" className="alert alert-danger">
        Failed to load smart analysis settings. {errorMessage(error, 'Please try again.')}
      </p>
    )
  }

  if (!current) return null

  const saving = saveMutation.isPending
  const saveError = saveMutation.error
    ? errorMessage(saveMutation.error, 'Failed to save smart analysis settings.')
    : null
  const saveMsg = saveMutation.isSuccess ? 'Smart analysis settings saved.' : null

  return (
    <form
      className="card mb-20"
      aria-label="Smart news analysis"
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        saveMutation.mutate()
      }}
    >
      <div className="schedule-card-header">
        <span className="schedule-name">Smart news analysis</span>
        <label className="toggle-row" style={{ cursor: 'pointer' }}>
          <input
            id="news-analysis-enabled"
            type="checkbox"
            className="checkbox-folio"
            checked={current.enabled}
            disabled={saving}
            onChange={(e) => update({ enabled: e.target.checked })}
            aria-label="Enable smart news analysis"
          />
          <span className="toggle-label">{current.enabled ? 'Enabled' : 'Disabled'}</span>
        </label>
      </div>

      <p className="muted-text mt-8">
        When on, each incoming news article is scored for significance by{' '}
        {llmName ? <strong>{llmName}</strong> : 'your configured LLM provider'} (an external, third-party
        provider) before it is cached. Articles scoring below the threshold are not saved. Off by default, and
        off behaves exactly like today — nothing changes in how news is ingested or shown.
      </p>

      {current.enabled && (
        <div className="schedule-fields">
          <div className="form-group">
            <label htmlFor="news-analysis-threshold" className="form-label">
              Importance threshold — currently <strong>{current.importance_threshold}</strong>
              /100
            </label>
            <input
              id="news-analysis-threshold"
              type="range"
              className="input-folio"
              min={0}
              max={100}
              step={5}
              value={current.importance_threshold}
              disabled={saving}
              style={{ maxWidth: 300 }}
              onChange={(e) => update({ importance_threshold: parseInt(e.target.value, 10) })}
            />
            <p className="form-hint">
              Articles scored below this are not saved. Higher means fewer, more significant articles.
            </p>
          </div>

          {!llmConfigured && (
            <p role="alert" className="alert alert-warning">
              Smart analysis is on, but no LLM provider is configured yet — every article will be ingested
              unanalyzed (same as off) until you add one on the Connections page.
            </p>
          )}
        </div>
      )}

      {saveError !== null && (
        <p role="alert" className="alert alert-danger mt-12">
          {saveError}
        </p>
      )}
      {saveMsg !== null && (
        <p role="status" className="alert alert-success mt-12">
          {saveMsg}
        </p>
      )}

      <div className="btn-group mt-12">
        <button type="submit" className="btn btn-primary" disabled={saving || draft === null}>
          {saving ? 'Saving…' : 'Save smart analysis settings'}
        </button>
        {draft !== null && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setDraft(null)
              saveMutation.reset()
            }}
            disabled={saving}
          >
            Discard changes
          </button>
        )}
      </div>
    </form>
  )
}

export default function SchedulesPage() {
  const queryClient = useQueryClient()

  const { data, error, isLoading } = useQuery({
    queryKey: queryKeys.settings(),
    queryFn: fetchSettings,
  })

  const [draft, setDraft] = useState<SettingsResponse | null>(null)

  const current = draft ?? data ?? null

  const saveMutation = useMutation({
    mutationFn: () => {
      // Send only the two fields this page owns. Echoing the whole GET payload
      // back also sent next_due_at and a possibly stale freshness_seconds, and
      // the server used to let the latter override interval_seconds (AUD-397).
      // A row with no interval set comes back as interval_seconds: 0, which the
      // server rejects with 422 — and the PATCH is all-or-nothing, so echoing it
      // back would fail the whole save over a schedule this page doesn't manage.
      const schedules = Object.fromEntries(
        Object.entries(current!.schedules ?? {})
          .filter(([, config]) => (config?.interval_seconds ?? 0) > 0)
          .map(([kind, config]) => [
            kind,
            { enabled: config!.enabled, interval_seconds: config!.interval_seconds },
          ]),
      )
      return patchSettings({ revision: data!.revision, schedules })
    },
    onSuccess: () => {
      setDraft(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings() })
    },
  })

  function updateSchedule(
    kind: 'balances' | 'discovery' | 'quotes',
    intervalSeconds: number,
    enabled: boolean,
  ) {
    if (!current) return
    setDraft({
      ...current,
      schedules: {
        ...current.schedules,
        [kind]: {
          ...(current.schedules?.[kind] ?? {}),
          interval_seconds: intervalSeconds,
          // freshness_seconds is the same server-side column under a second
          // name; leaving the fetched value in place made the draft internally
          // inconsistent (AUD-397).
          freshness_seconds: intervalSeconds,
          enabled,
        },
      },
    })
    saveMutation.reset()
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!current || !data) return
    saveMutation.mutate()
  }

  const saving = saveMutation.isPending
  const saveError = saveMutation.error ? errorMessage(saveMutation.error, 'Failed to save settings.') : null
  const saveMsg = saveMutation.isSuccess ? 'Schedule settings saved.' : null

  if (isLoading) return <p aria-busy="true">Loading schedule settings…</p>

  if (error) {
    return (
      <p role="alert" className="alert alert-danger">
        Failed to load settings. {errorMessage(error, 'Please try again.')}
      </p>
    )
  }

  if (!current) return null

  const balances = current.schedules?.balances
  const discovery = current.schedules?.discovery
  const quotes = current.schedules?.quotes

  return (
    <div>
      <p className="page-subheading">
        Configure how often audr fetches balances, discovers tokens, and retrieves price quotes. Changes take
        effect after the current run completes.
      </p>

      <NewsAnalysisCard />

      <div className="card mb-20">
        <div className="metric-label mb-8">Projected usage</div>
        <p className="fw-600">{usageProjection(current)}</p>
        <p className="muted-text mt-8">
          Free-tier providers typically cap at 100–10,000 requests/day. Set intervals conservatively and
          monitor your provider dashboard.
        </p>
      </div>

      <form onSubmit={handleSubmit} aria-label="Schedule settings">
        <div style={{ display: 'grid', gap: 14, marginBottom: 20 }}>
          <ScheduleCard
            id="balances"
            label="Balance scans"
            kind="balances"
            intervalSeconds={balances?.interval_seconds ?? 3600}
            enabled={balances?.enabled ?? true}
            nextDueAt={balances?.next_due_at}
            onChange={(s, en) => updateSchedule('balances', s, en)}
            disabled={saving}
          />

          <ScheduleCard
            id="discovery"
            label="Token discovery"
            kind="discovery"
            intervalSeconds={discovery?.interval_seconds ?? 86400}
            enabled={discovery?.enabled ?? true}
            nextDueAt={discovery?.next_due_at}
            onChange={(s, en) => updateSchedule('discovery', s, en)}
            disabled={saving}
          />

          <ScheduleCard
            id="quotes"
            label="Price quotes"
            kind="quotes"
            intervalSeconds={quotes?.interval_seconds ?? 3600}
            enabled={quotes?.enabled ?? true}
            nextDueAt={quotes?.next_due_at}
            onChange={(s, en) => updateSchedule('quotes', s, en)}
            disabled={saving}
          />
        </div>

        {saveError !== null && (
          <p role="alert" className="alert alert-danger mb-12">
            {saveError}
          </p>
        )}
        {saveMsg !== null && (
          <p role="status" className="alert alert-success mb-12">
            {saveMsg}
          </p>
        )}

        <div className="btn-group">
          <button type="submit" className="btn btn-primary" disabled={saving || draft === null}>
            {saving ? 'Saving…' : 'Save schedule settings'}
          </button>
          {draft !== null && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setDraft(null)
                saveMutation.reset()
              }}
              disabled={saving}
            >
              Discard changes
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
