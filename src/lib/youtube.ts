import type { ChannelInfo } from './db'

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
    throw new YouTubeApiError(0, 'network', '네트워크 오류')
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

/** Korean user-facing message for an API failure. */
export function errorMessage(e: unknown): string {
  if (!(e instanceof YouTubeApiError)) return '알 수 없는 오류가 발생했습니다'
  switch (e.reason) {
    case 'keyInvalid':
    case 'badRequest':
      return 'API 키가 올바르지 않습니다'
    case 'quotaExceeded':
    case 'dailyLimitExceeded':
    case 'rateLimitExceeded':
      return '오늘의 API 할당량을 모두 썼습니다. 내일 다시 시도됩니다'
    case 'accessNotConfigured':
    case 'SERVICE_DISABLED':
      return 'GCP 프로젝트에서 YouTube Data API v3를 사용 설정해 주세요'
    case 'forbidden':
    case 'PERMISSION_DENIED':
    case 'ipRefererBlocked':
    case 'API_KEY_HTTP_REFERRER_BLOCKED':
      return '이 키로는 호출할 수 없습니다. 키 제한(API·referrer) 설정을 확인해 주세요'
    case 'network':
      return '네트워크에 연결할 수 없습니다'
    default:
      return `YouTube API 오류 (${e.reason})`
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
