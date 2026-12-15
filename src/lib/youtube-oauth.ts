/**
 * YouTube Data API v3 calls that need the user's OAuth token (M5).
 * Only subscription/channel IDs and the bearer token leave the device.
 */

import { activeI18n } from './i18n/core'

const API = 'https://www.googleapis.com/youtube/v3/subscriptions'
/** 200 pages × 50 = 10,000 subscriptions; YouTube caps subscriptions far below that. */
const MAX_PAGES = 200

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>

const defaultFetch: FetchFn = (input, init) => globalThis.fetch(input, init)

export type YouTubeErrorReason =
  /** Daily quota used up (403 quotaExceeded / dailyLimitExceeded). Stop; resume tomorrow. */
  | 'quotaExceeded'
  /** Per-minute/user rate limit (403/429). Transient. */
  | 'rateLimitExceeded'
  /** 401: token expired or revoked. Log in again. */
  | 'authError'
  /** 404: the subscription no longer exists = already unsubscribed. */
  | 'subscriptionNotFound'
  /** 5xx / backendError. Transient. */
  | 'backendError'
  /** fetch() itself failed (offline, DNS…). Transient. */
  | 'networkError'
  /** Anything else (403 forbidden, 400…). Permanent for this item. */
  | 'other'

const TRANSIENT: ReadonlySet<YouTubeErrorReason> = new Set([
  'rateLimitExceeded',
  'backendError',
  'networkError',
])

export class YouTubeApiError extends Error {
  readonly reason: YouTubeErrorReason
  readonly status: number
  /** `error.errors[0].reason` from the API body, if any. */
  readonly apiReason: string | undefined
  constructor(reason: YouTubeErrorReason, status: number, apiReason?: string, message?: string) {
    super(message ?? `YouTube API ${reason} (${status}${apiReason ? `, ${apiReason}` : ''})`)
    this.name = 'YouTubeApiError'
    this.reason = reason
    this.status = status
    this.apiReason = apiReason
  }
  get transient(): boolean {
    return TRANSIENT.has(this.reason)
  }
}

interface ApiErrorBody {
  error?: {
    code?: number
    message?: string
    status?: string
    errors?: { reason?: string; message?: string }[]
  }
}

export function classify(status: number, apiReason?: string): YouTubeErrorReason {
  if (apiReason === 'quotaExceeded' || apiReason === 'dailyLimitExceeded') return 'quotaExceeded'
  if (apiReason === 'rateLimitExceeded' || apiReason === 'userRateLimitExceeded') {
    return 'rateLimitExceeded'
  }
  if (status === 401) return 'authError'
  if (status === 404) return 'subscriptionNotFound'
  if (status === 429) return 'rateLimitExceeded'
  if (status >= 500 || apiReason === 'backendError') return 'backendError'
  return 'other'
}

async function toError(res: Response): Promise<YouTubeApiError> {
  let body: ApiErrorBody = {}
  try {
    body = (await res.json()) as ApiErrorBody
  } catch {
    // Non-JSON error body: classify by status only.
  }
  const apiReason = body.error?.errors?.[0]?.reason
  const msg = body.error?.message
  return new YouTubeApiError(
    classify(res.status, apiReason),
    res.status,
    apiReason,
    msg ? `${msg} (${res.status})` : undefined,
  )
}

async function call(
  fetchFn: FetchFn,
  url: string,
  init: RequestInit,
  signal?: AbortSignal,
): Promise<Response> {
  let res: Response
  try {
    res = await fetchFn(url, {
      ...init,
      signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
  } catch (err) {
    if (signal?.aborted) throw err
    throw new YouTubeApiError(
      'networkError',
      0,
      undefined,
      activeI18n().t('common.networkErrorDetail', {
        detail: err instanceof Error ? err.message : String(err),
      }),
    )
  }
  if (!res.ok) throw await toError(res)
  return res
}

interface SubscriptionListResponse {
  nextPageToken?: string
  items?: { id?: string; snippet?: { resourceId?: { channelId?: string } } }[]
}

/**
 * All of the user's subscriptions as channelId → subscriptionId.
 * `subscriptions.list?part=snippet&mine=true&maxResults=50`, paginated; 1 quota unit per page.
 */
export async function listMySubscriptions(
  token: string,
  fetchFn: FetchFn = defaultFetch,
  signal?: AbortSignal,
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  let pageToken: string | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = new URLSearchParams({ part: 'snippet', mine: 'true', maxResults: '50' })
    if (pageToken) q.set('pageToken', pageToken)
    const res = await call(
      fetchFn,
      `${API}?${q}`,
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } },
      signal,
    )
    const data = (await res.json()) as SubscriptionListResponse
    for (const it of data.items ?? []) {
      const ch = it.snippet?.resourceId?.channelId
      if (it.id && ch) map.set(ch, it.id)
    }
    pageToken = data.nextPageToken
    if (!pageToken) break
  }
  return map
}

export interface MyChannel {
  id: string
  title: string
  /** https only, or '' (shown as a letter avatar). */
  thumbnailUrl: string
}

interface ChannelListResponse {
  items?: {
    id?: string
    snippet?: { title?: string; thumbnails?: Record<string, { url?: string } | undefined> }
  }[]
}

/**
 * The YouTube channel the token acts for (`channels?part=snippet&mine=true`, 1 unit), shown so
 * the user can see which account they picked. Null when the account has no channel.
 */
export async function getMyChannel(
  token: string,
  fetchFn: FetchFn = defaultFetch,
  signal?: AbortSignal,
): Promise<MyChannel | null> {
  const q = new URLSearchParams({ part: 'snippet', mine: 'true', maxResults: '1' })
  const res = await call(
    fetchFn,
    `https://www.googleapis.com/youtube/v3/channels?${q}`,
    { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } },
    signal,
  )
  const it = ((await res.json()) as ChannelListResponse).items?.[0]
  if (!it?.id) return null
  const th = it.snippet?.thumbnails
  const url = th?.default?.url ?? th?.medium?.url ?? ''
  return {
    id: it.id,
    title: it.snippet?.title ?? '',
    thumbnailUrl: /^https:\/\//.test(url) ? url : '',
  }
}

/** `subscriptions.delete?id=…` (subscription ID, not channel ID); 50 quota units. */
export async function deleteSubscription(
  token: string,
  subscriptionId: string,
  fetchFn: FetchFn = defaultFetch,
  signal?: AbortSignal,
): Promise<void> {
  const q = new URLSearchParams({ id: subscriptionId })
  await call(
    fetchFn,
    `${API}?${q}`,
    { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
    signal,
  )
}

/** Units for one run: list pages + 50 per delete. */
export function estimateQuota(subscriptionCount: number, deletes: number): number {
  return Math.max(1, Math.ceil(subscriptionCount / 50)) + 50 * deletes
}

export const DAILY_QUOTA = 10_000
export const DELETE_COST = 50
