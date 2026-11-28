import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { patchWallet, triggerJob } from '../../api/client'
import type { WalletItem } from '../../api/client'
import { errorMessage } from '../../api/errorMessage'
import { shortenAddress } from '../../portfolio/events'
import type { WalletValue } from '../../portfolio/walletValue'
import { IconCopy, IconRefresh } from '../Icons'
import ActionMenu from '../ActionMenu'
import type { ActionMenuItem } from '../ActionMenu'
import MoneyValue from '../MoneyValue'
import { relativeTime } from '../MyAssetsNewsPanel'
import DeleteWalletModal from './DeleteWalletModal'

const NETWORK_NAMES: Record<number, string> = { 1: 'Ethereum' }

const SEARCH_EXPLAINER =
  'Refresh re-reads tokens already known for this address. A token search checks the token catalog for anything else it holds.'

/**
 * The token-search (discovery) line in plain words, plus whether the card
 * should offer to run it right there. A search that never ran or stopped
 * part-way is the case the owner has to act on; a finished one only needs
 * a rerun from the ⋯ menu.
 */
function tokenSearchStatus(coverage: WalletItem['coverage']): { text: string; offerSearch: boolean } {
  if (!coverage) return { text: 'Token search hasn’t run yet', offerSearch: true }
  const checked = coverage.catalog_attempted ?? 0
  const total = coverage.catalog_total ?? '?'
  if (coverage.status === 'completed' && coverage.completed_at) {
    return {
      text: `Token search done · ${coverage.catalog_total ?? '?'} catalog tokens checked`,
      offerSearch: false,
    }
  }
  if (coverage.status === 'running') {
    return { text: `Searching for tokens… ${checked} of ${total} checked`, offerSearch: false }
  }
  if (coverage.status === 'partial') {
    return { text: `Token search stopped part-way · ${checked} of ${total} checked`, offerSearch: true }
  }
  return { text: 'Token search hasn’t run yet', offerSearch: true }
}

export default function WalletCard({
  wallet,
  value,
  valueState,
  onChanged,
  onDeleted,
}: {
  wallet: WalletItem
  /** Undefined when the snapshot has no holdings for this wallet yet. */
  value: WalletValue | undefined
  valueState: 'loading' | 'error' | 'ready'
  onChanged: () => void
  onDeleted: (summary: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [label, setLabel] = useState(wallet.label ?? '')
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [jobMsg, setJobMsg] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(t)
  }, [copied])

  const saveLabelMutation = useMutation({
    mutationFn: () => patchWallet(wallet.id, { label: label.trim() || null }),
    onSuccess: () => {
      setEditing(false)
      onChanged()
    },
  })

  const toggleTrackingMutation = useMutation({
    mutationFn: () => patchWallet(wallet.id, { tracking_active: !wallet.tracking_active }),
    onSuccess: onChanged,
  })

  const refreshMutation = useMutation({
    mutationFn: () => triggerJob('balances', wallet.id),
    onSuccess: () => setJobMsg('Balance refresh queued.'),
  })

  const discoverMutation = useMutation({
    mutationFn: () => triggerJob('discovery', wallet.id),
    onSuccess: () => setJobMsg('Token search queued — new tokens appear here once it finishes.'),
  })

  const allMutations = [saveLabelMutation, toggleTrackingMutation, refreshMutation, discoverMutation]

  // These four actions used to share one `error` state, so starting any one
  // of them cleared whatever the others had left behind — keep that so the
  // card never shows a stale error from an unrelated action.
  function resetOtherErrors(except: (typeof allMutations)[number]) {
    for (const m of allMutations) if (m !== except) m.reset()
  }

  function handleSaveLabel(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    resetOtherErrors(saveLabelMutation)
    saveLabelMutation.mutate()
  }

  function handleToggleTracking() {
    resetOtherErrors(toggleTrackingMutation)
    toggleTrackingMutation.mutate()
  }

  function handleRefreshWallet() {
    resetOtherErrors(refreshMutation)
    setJobMsg(null)
    refreshMutation.mutate()
  }

  function handleDiscoverWallet() {
    resetOtherErrors(discoverMutation)
    setJobMsg(null)
    discoverMutation.mutate()
  }

  function handleCopy() {
    void navigator.clipboard?.writeText(wallet.address).then(
      () => setCopied(true),
      () => undefined,
    )
  }

  const saving = saveLabelMutation.isPending || toggleTrackingMutation.isPending
  const jobPending = refreshMutation.isPending ? 'balances' : discoverMutation.isPending ? 'discovery' : null

  const failed = allMutations.find((m) => m.error)
  const error = failed
    ? errorMessage(
        failed.error,
        failed === saveLabelMutation
          ? 'Failed to save the name.'
          : failed === toggleTrackingMutation
            ? 'Failed to update tracking.'
            : failed === refreshMutation
              ? 'Failed to queue refresh.'
              : 'Failed to queue the token search.',
      )
    : null

  const search = tokenSearchStatus(wallet.coverage)
  const network = NETWORK_NAMES[wallet.chain_id] ?? `Chain ${wallet.chain_id}`
  const displayName = wallet.label ?? 'Unnamed address'

  const menuItems: ActionMenuItem[] = [
    { label: 'Rename', onSelect: () => setEditing(true), disabled: saving },
    ...(wallet.tracking_active && !search.offerSearch
      ? [
          {
            label: 'Search for tokens again',
            ariaLabel: `Search for tokens again for ${wallet.address}`,
            onSelect: handleDiscoverWallet,
            disabled: jobPending !== null,
          },
        ]
      : []),
    {
      label: wallet.tracking_active ? 'Stop tracking' : 'Resume tracking',
      ariaLabel: wallet.tracking_active ? 'Stop tracking this address' : 'Resume tracking this address',
      onSelect: handleToggleTracking,
      disabled: saving,
    },
    {
      label: 'Delete address…',
      ariaLabel: `Delete ${wallet.address} permanently`,
      onSelect: () => setConfirmingDelete(true),
      danger: true,
      disabled: saving,
    },
  ]

  return (
    <li className="wallet-card">
      <div className="wallet-card-header">
        <div className="wallet-card-identity">
          {editing ? (
            <form onSubmit={handleSaveLabel} aria-label="Edit label" className="row">
              <input
                type="text"
                className="input-folio"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                disabled={saving}
                autoComplete="off"
                aria-label="Address name"
                placeholder="Name this address"
                style={{ flex: 1 }}
              />
              <button type="submit" className="btn btn-sm btn-primary" disabled={saving}>
                {saveLabelMutation.isPending ? 'Saving…' : 'Save'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setEditing(false)}
                disabled={saving}
              >
                Cancel
              </button>
            </form>
          ) : (
            <div className="row gap-8">
              <span className={`wallet-label${wallet.label ? '' : ' text-muted'}`}>{displayName}</span>
              {!wallet.tracking_active && <span className="badge badge-neutral">Not tracked</span>}
            </div>
          )}
          <div className="wallet-address-row mt-4">
            <span className="wallet-network">{network}</span>
            <span className="wallet-address" title={wallet.address}>
              {shortenAddress(wallet.address)}
            </span>
            <button
              type="button"
              className="btn btn-sm btn-ghost wallet-copy-btn"
              onClick={handleCopy}
              aria-label={`Copy address ${wallet.address}`}
              title="Copy full address"
            >
              <IconCopy width={14} height={14} />
              {copied && <span role="status">Copied</span>}
            </button>
          </div>
        </div>

        <div className="wallet-card-value">
          <div className="wallet-value">
            {valueState === 'loading' ? (
              <span className="text-muted" aria-busy="true">
                …
              </span>
            ) : valueState === 'error' || value === undefined || value.valueUsd === null ? (
              <span className="text-muted">—</span>
            ) : (
              <MoneyValue value={value.valueUsd} />
            )}
          </div>
          <div className="wallet-updated text-muted">
            {valueState === 'error'
              ? 'Value unavailable'
              : valueState === 'loading'
                ? ''
                : value?.updatedAt
                  ? `Updated ${relativeTime(value.updatedAt)}`
                  : wallet.tracking_active
                    ? 'No balances read yet'
                    : 'Not counted in the total'}
            {value?.partial && valueState === 'ready' && ' · some tokens unpriced'}
          </div>
        </div>
      </div>

      <div className="wallet-meta">
        <span className="muted-text">{search.text}</span>
        {search.offerSearch && wallet.tracking_active && (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={handleDiscoverWallet}
            disabled={saving || jobPending !== null}
            aria-label={`Discover tokens for ${wallet.address}`}
            title={SEARCH_EXPLAINER}
          >
            {jobPending === 'discovery' ? 'Searching…' : 'Search for tokens'}
          </button>
        )}
        <div className="wallet-actions">
          {wallet.tracking_active ? (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={handleRefreshWallet}
              disabled={saving || jobPending !== null}
              aria-label={`Refresh balances for ${wallet.address}`}
            >
              <IconRefresh width={14} height={14} />
              {jobPending === 'balances' ? 'Refreshing…' : 'Refresh'}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={handleToggleTracking}
              disabled={saving}
              aria-label={`Resume tracking ${wallet.address}`}
            >
              {toggleTrackingMutation.isPending ? 'Resuming…' : 'Resume tracking'}
            </button>
          )}
          <ActionMenu items={menuItems} triggerLabel={`More actions for ${displayName}`} />
        </div>
      </div>

      {search.offerSearch && wallet.tracking_active && <p className="form-hint mt-4">{SEARCH_EXPLAINER}</p>}

      {jobMsg !== null && (
        <p role="status" className="muted-text mt-8">
          {jobMsg}
        </p>
      )}

      {!wallet.tracking_active && (
        <p className="muted-text mt-8">
          Not tracked: this address is left out of balances and the total, but its history is kept.
        </p>
      )}

      {error !== null && (
        <p role="alert" className="alert alert-danger mt-8">
          {error}
        </p>
      )}

      {confirmingDelete && (
        <DeleteWalletModal wallet={wallet} onDeleted={onDeleted} onClose={() => setConfirmingDelete(false)} />
      )}
    </li>
  )
}
