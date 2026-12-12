// Minimal YouTube Data API v3 client for the local server. Only ids and the key leave the machine.

const BASE = 'https://www.googleapis.com/youtube/v3/'

export type FetchFn = typeof fetch

export class YtError extends Error {
  readonly status: number
  /** e.g. keyInvalid, quotaExceeded, playlistNotFound, network */
  readonly reason: string

  constructor(status: number, reason: string, message: string) {
    super(message)
    this.name = 'YtError'
    this.status = status
    this.reason = reason
  }
}

export type ErrorKind = 'quota' | 'key' | 'network' | 'other'

export function classifyError(e: unknown): ErrorKind {
  if (!(e instanceof YtError)) return 'other'
  if (e.status === 0 || e.reason === 'network') return 'network'
  if (['quotaExceeded', 'dailyLimitExceeded'].includes(e.reason)) return 'quota'
  if (
    [
      'keyInvalid',
      'forbidden',
      'accessNotConfigured',
      'ipRefererBlocked',
      'API_KEY_INVALID',
    ].includes(e.reason) ||
    (e.status === 400 && /api key/i.test(e.message)) ||
    e.status === 401 ||
    (e.status === 403 && e.reason !== 'rateLimitExceeded' && e.reason !== 'userRateLimitExceeded')
  ) {
    return 'key'
  }
  return 'other'
}

interface ApiErrorBody {
  error?: { message?: string; status?: string; errors?: { reason?: string }[] }
}

async function call<T>(
  endpoint: string,
  params: Record<string, string>,
  apiKey: string,
  fetchFn: FetchFn,
): Promise<T> {
  const url = `${BASE}${endpoint}?${new URLSearchParams({ ...params, key: apiKey })}`
  let res: Response
  try {
    res = await fetchFn(url)
  } catch {
    throw new YtError(0, 'network', '네트워크 오류')
  }
  if (!res.ok) {
    let body: ApiErrorBody = {}
    try {
      body = (await res.json()) as ApiErrorBody
    } catch {
      // non-JSON error body
    }
    const e = body.error
    const reason = e?.errors?.[0]?.reason ?? e?.status ?? `http${res.status}`
    throw new YtError(res.status, reason, e?.message ?? `HTTP ${res.status}`)
  }
  try {
    return (await res.json()) as T
  } catch {
    throw new YtError(0, 'network', '응답을 읽지 못했습니다')
  }
}

export interface ChannelItem {
  id?: string
  snippet?: {
    publishedAt?: string
    description?: string
    customUrl?: string
    thumbnails?: { medium?: { url?: string }; default?: { url?: string } }
  }
  statistics?: { hiddenSubscriberCount?: boolean; subscriberCount?: string; videoCount?: string }
}

/** channels.list part=snippet,statistics, up to 50 ids (1 unit). Missing ids are absent from the map. */
export async function fetchChannels(
  ids: string[],
  apiKey: string,
  fetchFn: FetchFn,
): Promise<Map<string, ChannelItem>> {
  const body = await call<{ items?: ChannelItem[] }>(
    'channels',
    { part: 'snippet,statistics', id: ids.join(','), maxResults: '50' },
    apiKey,
    fetchFn,
  )
  const out = new Map<string, ChannelItem>()
  for (const item of body.items ?? []) if (item.id) out.set(item.id, item)
  return out
}

export interface Upload {
  id: string
  title: string
  /** Unix ms. */
  publishedAt: number
  thumbnailUrl?: string
}

interface PlaylistItem {
  snippet?: {
    title?: string
    resourceId?: { videoId?: string }
    thumbnails?: Record<string, { url?: string } | undefined>
  }
  contentDetails?: { videoId?: string; videoPublishedAt?: string }
}

/**
 * The newest 50 uploads (uploads playlist, part=snippet,contentDetails, 1 unit), newest first.
 * Private and deleted videos (no videoPublishedAt) are skipped. null when the playlist does not exist.
 */
export async function fetchUploads(
  channelId: string,
  apiKey: string,
  fetchFn: FetchFn,
): Promise<Upload[] | null> {
  const playlistId = `UU${channelId.slice(2)}`
  try {
    const body = await call<{ items?: PlaylistItem[] }>(
      'playlistItems',
      { part: 'snippet,contentDetails', playlistId, maxResults: '50' },
      apiKey,
      fetchFn,
    )
    const out: Upload[] = []
    for (const it of body.items ?? []) {
      const t = Date.parse(it.contentDetails?.videoPublishedAt ?? '')
      const id = it.contentDetails?.videoId ?? it.snippet?.resourceId?.videoId
      if (!Number.isFinite(t) || !id) continue
      const th = it.snippet?.thumbnails
      const thumb = th?.medium?.url ?? th?.default?.url
      out.push({
        id,
        title: it.snippet?.title ?? '',
        publishedAt: t,
        ...(thumb ? { thumbnailUrl: thumb } : {}),
      })
    }
    return out.sort((a, b) => b.publishedAt - a.publishedAt)
  } catch (e) {
    if (
      e instanceof YtError &&
      (e.reason === 'playlistNotFound' || e.reason === 'playlistItemsNotAccessible')
    ) {
      return null
    }
    throw e
  }
}

/** ISO-8601 duration (PT1H2M3S, P1DT2H, P0D) to seconds; null when it does not parse. */
export function parseIsoDuration(s: string | undefined): number | null {
  if (!s) return null
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(s)
  if (!m || s === 'P' || s.endsWith('T')) return null
  const [, d, h, mi, sec] = m.map((x) => (x === undefined ? 0 : Number(x)))
  return d * 86400 + h * 3600 + mi * 60 + sec
}

/** videos.list part=contentDetails, up to 50 ids (1 unit). Missing ids are absent from the map. */
export async function fetchVideoDurations(
  ids: string[],
  apiKey: string,
  fetchFn: FetchFn,
): Promise<Map<string, number | null>> {
  const body = await call<{ items?: { id?: string; contentDetails?: { duration?: string } }[] }>(
    'videos',
    { part: 'contentDetails', id: ids.join(','), maxResults: '50' },
    apiKey,
    fetchFn,
  )
  const out = new Map<string, number | null>()
  for (const item of body.items ?? []) {
    if (item.id) out.set(item.id, parseIsoDuration(item.contentDetails?.duration))
  }
  return out
}

export interface VideoStats {
  durationSec: number | null
  viewCount?: number
}

/** videos.list part=contentDetails,statistics, up to 50 ids (1 unit). Missing ids are absent. */
export async function fetchVideoStats(
  ids: string[],
  apiKey: string,
  fetchFn: FetchFn,
): Promise<Map<string, VideoStats>> {
  const body = await call<{
    items?: {
      id?: string
      contentDetails?: { duration?: string }
      statistics?: { viewCount?: string }
    }[]
  }>(
    'videos',
    { part: 'contentDetails,statistics', id: ids.join(','), maxResults: '50' },
    apiKey,
    fetchFn,
  )
  const out = new Map<string, VideoStats>()
  for (const item of body.items ?? []) {
    if (!item.id) continue
    const views = Number(item.statistics?.viewCount)
    out.set(item.id, {
      durationSec: parseIsoDuration(item.contentDetails?.duration),
      ...(item.statistics?.viewCount !== undefined && Number.isFinite(views)
        ? { viewCount: views }
        : {}),
    })
  }
  return out
}
