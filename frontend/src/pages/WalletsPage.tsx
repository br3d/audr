import { useState } from 'react'
import { fetchPortfolio, fetchWallets, triggerJob } from '../api/client'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../api/queryKeys'
import { errorMessage } from '../api/errorMessage'
import { IconPlus, IconRefresh } from '../components/Icons'
import AddWalletModal from '../components/wallets/AddWalletModal'
import WalletCard from '../components/wallets/WalletCard'
import { walletValues } from '../portfolio/walletValue'

export default function WalletsPage() {
  const queryClient = useQueryClient()
  const [showModal, setShowModal] = useState(false)
  const [jobMsg, setJobMsg] = useState<string | null>(null)

  const { data, error, isLoading, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: queryKeys.wallets(),
    queryFn: ({ pageParam }) => fetchWallets(pageParam as string | undefined),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
  })

  // AUD-975: card values come from the same snapshot as the dashboard total.
  const portfolioQuery = useQuery({
    queryKey: queryKeys.portfolio(),
    queryFn: () => fetchPortfolio(),
  })
  const values = walletValues(portfolioQuery.data?.holdings ?? [])
  const valueState = portfolioQuery.isPending ? 'loading' : portfolioQuery.isError ? 'error' : 'ready'

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: queryKeys.wallets() })
    void queryClient.invalidateQueries({ queryKey: queryKeys.portfolio() })
  }

  const refreshAllMutation = useMutation({
    mutationFn: () => triggerJob('balances'),
    onSuccess: () => setJobMsg('Balance refresh queued.'),
  })

  const discoverAllMutation = useMutation({
    mutationFn: () => triggerJob('discovery'),
    onSuccess: () =>
      setJobMsg('Token search queued for every tracked address — new tokens appear once it finishes.'),
  })

  function handleRefresh() {
    discoverAllMutation.reset()
    setJobMsg(null)
    refreshAllMutation.mutate()
  }

  function handleDiscover() {
    refreshAllMutation.reset()
    setJobMsg(null)
    discoverAllMutation.mutate()
  }

  const jobError = refreshAllMutation.error
    ? errorMessage(refreshAllMutation.error, 'Failed to queue refresh.')
    : discoverAllMutation.error
      ? errorMessage(discoverAllMutation.error, 'Failed to queue the token search.')
      : null

  if (isLoading) {
    return <p aria-busy="true">Loading wallets…</p>
  }

  if (error) {
    return (
      <p role="alert" className="alert alert-danger">
        Failed to load wallets. {errorMessage(error, 'Please try again.')}
      </p>
    )
  }

  const wallets = data?.pages.flatMap((p) => p.items) ?? []

  return (
    <div>
      <p className="page-subheading">
        Watch-only: add any public Ethereum address — no wallet connection or signature needed. Names are for
        your reference and do not imply ownership was verified.
      </p>

      <div className="toolbar mb-16">
        <button type="button" className="btn btn-primary" onClick={() => setShowModal(true)}>
          <IconPlus width={14} height={14} />
          Add address
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={handleRefresh}
          aria-label="Refresh all balances"
          title="Refresh balances for every tracked address — spends an RPC call per address."
        >
          <IconRefresh width={14} height={14} />
          Refresh all balances
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={handleDiscover}
          aria-label="Discover tokens (all)"
          title="Search the token catalog for every tracked address — spends RPC calls per address."
        >
          Search for tokens (all)
        </button>
        {jobMsg !== null && (
          <p role="status" className="muted-text">
            {jobMsg}
          </p>
        )}
        {jobError !== null && (
          <p role="alert" className="alert alert-danger">
            {jobError}
          </p>
        )}
      </div>

      {wallets.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">👜</div>
          <div className="empty-state-text">No tracked addresses</div>
          <div className="empty-state-hint">
            Add an Ethereum address to get started — watch-only, no wallet connection needed.
          </div>
        </div>
      ) : (
        <>
          <ul className="wallet-grid" aria-label="Tracked addresses">
            {wallets.map((w) => (
              <WalletCard
                key={w.id}
                wallet={w}
                value={values.get(w.id)}
                valueState={valueState}
                onChanged={invalidate}
                onDeleted={(summary) => {
                  refreshAllMutation.reset()
                  discoverAllMutation.reset()
                  setJobMsg(summary)
                  invalidate()
                }}
              />
            ))}
          </ul>
          {hasNextPage && (
            <div className="mt-16" style={{ textAlign: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void fetchNextPage()}
                disabled={isFetchingNextPage}
              >
                {isFetchingNextPage ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </>
      )}

      {showModal && <AddWalletModal onAdded={invalidate} onClose={() => setShowModal(false)} />}
    </div>
  )
}
