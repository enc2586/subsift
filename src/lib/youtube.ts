import type { ChannelInfo } from './db'
import { activeI18n } from './i18n/core'
import type { I18n } from './i18n/core'

const CHANNELS_URL = 'https://www.googleapis.com/youtube/v3/channels'
/** channels.list accepts at most 50 ids per request (1 quota unit each). */
export const BATCH_SIZE = 50
/** A stable, public channel used only to check that a key works (part=id, 1 unit). */
const PROBE_CHANNEL_ID = 'UC_x5XG1OV2P6uZZ5FSM9Ttw'

export type FetchFn = typeof fetch

/** Error returned by the YouTube Data API (or a network failure with status 0). */
export class YouTubeApiError extends Error {
  readonly status: number
  /** e.g. keyInvalid, quotaExceeded, accessNotConfigured, forbidden, network */
  readonly reason: string

  constructor(status: number, reason: string, message: string) {
    super(message)
    this.name = 'YouTubeApiError'
    this.status = status
    this.reason = reason
  }
}

interface ApiErrorBody {
  error?: { code?: number; message?: string; status?: string; errors?: { reason?: string }[] }
}

async function toApiError(res: Response): Promise<YouTubeApiError> {
  let body: ApiErrorBody = {}
  try {
    body = (await res.json()) as ApiErrorBody
  } catch {
    // non-JSON error body
  }
  const e = body.error
  const reason = e?.errors?.[0]?.reason ?? e?.status ?? `http${res.status}`
  return new YouTubeApiError(res.status, reason, e?.message ?? `HTTP ${res.status}`)
}

interface ChannelItem {
  id?: string
  snippet?: {
    customUrl?: string
    description?: string
    thumbnails?: { medium?: { url?: string }; default?: { url?: string } }
  }
  statistics?: { hiddenSubscriberCount?: boolean; subscriberCount?: string }
}

/** Only the key and channel ids leave the browser. */
async function request(
  params: Record<string, string>,
  apiKey: string,
  fetchFn: FetchFn,
  signal?: AbortSignal,
): Promise<{ items?: ChannelItem[] }> {
  const url = `${CHANNELS_URL}?${new URLSearchParams({ ...params, key: apiKey })}`
  let res: Response
  try {
    res = await fetchFn(url, { signal })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new YouTubeApiError(0, 'network', activeI18n().t('common.networkError'))
  }
  if (!res.ok) throw await toApiError(res)
  return (await res.json()) as { items?: ChannelItem[] }
}

function toInfo(item: ChannelItem, now: number): ChannelInfo {
  const s = item.statistics
  const count = s && !s.hiddenSubscriberCount ? Number(s.subscriberCount) : NaN
  const t = item.snippet?.thumbnails
  const handle = item.snippet?.customUrl
  const description = item.snippet?.description?.trim()
  return {
    channelId: item.id ?? '',
    thumbnailUrl: t?.medium?.url ?? t?.default?.url,
    subscriberCount: Number.isFinite(count) ? count : undefined,
    ...(handle ? { handle: handle.startsWith('@') ? handle : `@${handle}` } : {}),
    ...(description ? { description } : {}),
    found: true,
    fetchedAt: now,
  }
}

/**
 * One `channels.list` request per 50 ids, sequentially. Ids missing from the response
 * come back with `found: false`. (`part=contentDetails` is not requested: it has no upload date.)
 * Throws YouTubeApiError; use `fetchBatch` to keep earlier batches.
 */
export async function fetchChannels(
  ids: string[],
  apiKey: string,
  fetchFn: FetchFn = fetch,
  signal?: AbortSignal,
): Promise<ChannelInfo[]> {
  const out: ChannelInfo[] = []
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    out.push(...(await fetchBatch(ids.slice(i, i + BATCH_SIZE), apiKey, fetchFn, signal)))
  }
  return out
}

/** A single request for at most BATCH_SIZE ids. */
export async function fetchBatch(
  ids: string[],
  apiKey: string,
  fetchFn: FetchFn = fetch,
  signal?: AbortSignal,
): Promise<ChannelInfo[]> {
  if (ids.length === 0) return []
  const data = await request(
    { part: 'snippet,statistics', id: ids.join(','), maxResults: String(BATCH_SIZE) },
    apiKey,
    fetchFn,
    signal,
  )
  const now = Date.now()
  const byId = new Map<string, ChannelInfo>()
  for (const item of data.items ?? []) {
    if (item.id) byId.set(item.id, toInfo(item, now))
  }
  return ids.map((id) => byId.get(id) ?? { channelId: id, found: false, fetchedAt: now })
}

/** User-facing message for an API failure, in the current language. */
export function errorMessage(e: unknown, l: I18n = activeI18n()): string {
  const { t } = l
  if (!(e instanceof YouTubeApiError)) return t('yt.unknown')
  switch (e.reason) {
    case 'keyInvalid':
    case 'badRequest':
      return t('yt.keyInvalid')
    case 'quotaExceeded':
    case 'dailyLimitExceeded':
    case 'rateLimitExceeded':
      return t('yt.quota')
    case 'accessNotConfigured':
    case 'SERVICE_DISABLED':
      return t('yt.notEnabled')
    case 'forbidden':
    case 'PERMISSION_DENIED':
    case 'ipRefererBlocked':
    case 'API_KEY_HTTP_REFERRER_BLOCKED':
      return t('yt.forbidden')
    case 'network':
      return t('yt.network')
    default:
      return t('yt.other', { reason: e.reason })
  }
}

/** Errors after which retrying more batches is pointless. */
export function isFatal(e: unknown): boolean {
  if (!(e instanceof YouTubeApiError)) return false
  return (
    e.status === 400 ||
    e.status === 403 ||
    e.reason === 'keyInvalid' ||
    e.reason === 'quotaExceeded' ||
    e.reason === 'network'
  )
}

/** Checks the key with one cheap call. Returns `{ ok: true }` or a Korean error message. */
export async function validateApiKey(
  apiKey: string,
  fetchFn: FetchFn = fetch,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await request({ part: 'id', id: PROBE_CHANNEL_ID }, apiKey, fetchFn)
    return { ok: true }
  } catch (e) {
    return { ok: false, error: errorMessage(e) }
  }
}
