import { useMutation, useQueryClient } from '@tanstack/react-query'
import { markAssetNewsRead, markNewsRead } from '../api/client'
import type { AssetNewsItem } from '../api/client'
import { queryKeys } from '../api/queryKeys'

/**
 * Read state for news headlines (AUD-979). An unread headline becomes read
 * when the owner opens it or presses "Mark read"; "Mark all read" clears one
 * asset. Best-effort like the alerts bell: a failed call leaves the item
 * "New", which is the safe side to fail on.
 */
export function useNewsRead() {
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.assetNewsAll() })

  const one = useMutation({ mutationFn: (newsId: string) => markNewsRead(newsId), onSuccess: refresh })
  const all = useMutation({ mutationFn: (assetId: string) => markAssetNewsRead(assetId), onSuccess: refresh })

  return {
    /** Mark *item* read unless it already is — safe to call on every open. */
    markRead: (item: AssetNewsItem) => {
      if (!item.read_at) one.mutate(item.id)
    },
    markAllRead: (assetId: string) => all.mutate(assetId),
    markingAll: all.isPending,
  }
}
