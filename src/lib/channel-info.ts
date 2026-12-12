import type { ChannelEnrichment } from './analysis'
import type { ChannelInfo } from './db'
import { BATCH_SIZE, errorMessage, fetchBatch, isFatal } from './youtube'
import type { FetchFn } from './youtube'

const DAY = 86_400_000
export const FOUND_TTL = 30 * DAY
export const MISSING_TTL = 7 * DAY

/** True when the cached entry is absent or older than its TTL. */
export function isStale(info: ChannelInfo | undefined, now: number): boolean {
  if (!info) return true
  return now - info.fetchedAt > (info.found ? FOUND_TTL : MISSING_TTL)
}

/** Unique ids needing a fetch, keeping the caller's priority order. */
export function idsToFetch(
  ids: string[],
  cache: ReadonlyMap<string, ChannelInfo>,
  now: number,
): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const id of ids) {
    if (seen.has(id)) continue
    seen.add(id)
    if (isStale(cache.get(id), now)) out.push(id)
  }
  return out
}

export interface EnsureDeps {
  fetchFn?: FetchFn
  /** Called after each batch with the fresh entries (persist + publish them). */
  onBatch: (infos: ChannelInfo[]) => void | Promise<void>
  signal?: AbortSignal
  now?: number
}

export interface EnsureResult {
  fetched: number
  requests: number
  /** Korean message when the run stopped early because of an error. */
  error?: string
}

/** Fetches stale ids in batches of 50, stopping on the first fatal error. */
export async function ensureInfo(
  ids: string[],
  cache: ReadonlyMap<string, ChannelInfo>,
  apiKey: string,
  deps: EnsureDeps,
): Promise<EnsureResult> {
  const result: EnsureResult = { fetched: 0, requests: 0 }
  if (!apiKey) return result
  const todo = idsToFetch(ids, cache, deps.now ?? Date.now())
  for (let i = 0; i < todo.length; i += BATCH_SIZE) {
    if (deps.signal?.aborted) break
    result.requests++
    try {
      const infos = await fetchBatch(
        todo.slice(i, i + BATCH_SIZE),
        apiKey,
        deps.fetchFn,
        deps.signal,
      )
      await deps.onBatch(infos)
      result.fetched += infos.length
    } catch (e) {
      if (deps.signal?.aborted) break
      result.error = errorMessage(e)
      if (isFatal(e)) break
      // Non-fatal (e.g. 5xx): skip this batch, try the next.
    }
  }
  return result
}

/** Server/hosted channel enrichment → the card's ChannelInfo cache entry. */
export function enrichmentToInfo(channelId: string, e: ChannelEnrichment): ChannelInfo {
  return {
    channelId,
    found: e.found,
    fetchedAt: e.fetchedAt,
    ...(e.thumbnailUrl ? { thumbnailUrl: e.thumbnailUrl } : {}),
    ...(e.subscriberCount !== undefined ? { subscriberCount: e.subscriberCount } : {}),
    ...(e.handle ? { handle: e.handle } : {}),
    ...(e.description ? { description: e.description } : {}),
    ...(e.recentUploads ? { recentUploads: e.recentUploads } : {}),
  }
}
