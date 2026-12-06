import { useInfiniteQuery } from '@tanstack/react-query'
import { fetchAssetNews } from '../api/client'
import type { AssetNewsItem } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { errorMessage } from '../api/errorMessage'
import { useNewsRead } from '../news/useNewsRead'

const PAGE_SIZE = 5

// `summary`/`importance` are written to `asset_news` only by the LLM
// significance gate (AUD-658) and exposed on AssetNewsItem by AUD-743 — null
// for every article ingested with the gate off, so each is rendered only
// when present.

export interface NewsFeedAsset {
  asset_id: string
  symbol: string
  percentage: string
  value_usd?: string | null
}

interface AssetNewsCardProps {
  asset: NewsFeedAsset
}

function formatPublishedAt(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}

function AssetNewsCard({ asset }: AssetNewsCardProps) {
  const { data, error, isLoading, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: queryKeys.assetNews(asset.asset_id),
    queryFn: ({ pageParam }) => fetchAssetNews(asset.asset_id, PAGE_SIZE, pageParam as number),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, p) => sum + p.news.length, 0)
      return loaded < lastPage.total ? loaded : undefined
    },
  })

  const items: AssetNewsItem[] = data?.pages.flatMap((p) => p.news) ?? []
  const total = data?.pages[0]?.total ?? null
  const unread = data?.pages[0]?.unread_count ?? 0
  const { markRead, markAllRead, markingAll } = useNewsRead()

  return (
    <div className="card mb-16" aria-label={`News for ${asset.symbol}`}>
      <div className="card-header">
        <div className="card-title">{asset.symbol}</div>
        <div className="card-header-actions">
          {unread > 0 && (
            <>
              <span className="badge badge-info">{unread} new</span>
              <button
                type="button"
                className="link-button"
                disabled={markingAll}
                onClick={() => markAllRead(asset.asset_id)}
              >
                Mark all read
              </button>
            </>
          )}
          <span className="badge badge-neutral" aria-label={`${asset.percentage} percent of portfolio`}>
            {asset.percentage}%
          </span>
        </div>
      </div>

      {isLoading && <p aria-busy="true">Loading news…</p>}

      {error && (
        <p role="alert" className="alert alert-danger">
          {errorMessage(error, 'Failed to load news.')}
        </p>
      )}

      {!isLoading && !error && total === 0 && (
        <p role="note" className="text-muted">
          No news cached yet for {asset.symbol}.
        </p>
      )}

      {items.length > 0 && (
        <ul role="list" className="news-list">
          {items.map((n) => (
            <li key={n.id} className={`news-item${n.read_at ? ' news-item--read' : ''}`}>
              {!n.read_at && <span className="badge badge-info news-item-new">New</span>}
              <a
                href={n.url}
                target="_blank"
                rel="noopener noreferrer"
                className="news-item-title"
                onClick={() => markRead(n)}
                onAuxClick={() => markRead(n)}
              >
                {n.title}
              </a>
              <div className="news-item-meta text-secondary">
                {n.news_site} · {formatPublishedAt(n.published_at)}
                {typeof n.importance === 'number' && (
                  <span
                    className="badge badge-neutral"
                    style={{ marginLeft: 8 }}
                    title="LLM-scored significance, 0–100"
                  >
                    Significance {n.importance}
                  </span>
                )}
              </div>
              {n.summary && <p className="news-item-summary text-secondary mt-4">{n.summary}</p>}
              {!n.read_at && (
                <div className="news-item-actions">
                  <button type="button" className="link-button" onClick={() => markRead(n)}>
                    Mark read
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {hasNextPage && (
        <button
          type="button"
          className="btn btn-secondary btn-sm mt-8"
          onClick={() => void fetchNextPage()}
          disabled={isFetchingNextPage}
        >
          {isFetchingNextPage ? 'Loading…' : 'Load more'}
        </button>
      )}
    </div>
  )
}

interface NewsFeedProps {
  items: NewsFeedAsset[]
}

export default function NewsFeed({ items }: NewsFeedProps) {
  if (items.length === 0) {
    return (
      <p role="note" className="text-muted">
        No assets with a known portfolio share to show news for yet.
      </p>
    )
  }

  return (
    <div>
      {items.map((asset) => (
        <AssetNewsCard key={asset.asset_id} asset={asset} />
      ))}
    </div>
  )
}
