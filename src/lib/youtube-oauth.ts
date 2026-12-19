/**
 * Bulk-unsubscribe calls, through the server (cloud/unsub.ts), which holds the user's OAuth token
 * and calls YouTube. The browser sends channel IDs only; its session cookie says whose account.
 */

import { CLOUD_API_VERSION, CLOUD_PATHS, DELETE_COST } from './cloud-api'
import type { SubscriptionsResponse, UnsubError, UnsubscribeResponse } from './cloud-api'
import { activeI18n } from './i18n/core'
import { cloudInit, cloudUrl } from './cloud-url'

export { DELETE_COST }

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>

const defaultFetch: FetchFn = (input, init) => globalThis.fetch(input, init)

export type YouTubeErrorReason =
  /** The project's daily quota is used up. Stop; resume tomorrow. */
  | 'quotaExceeded'
  /** This account used its share for today. Stop; resume tomorrow. */
  | 'accountLimit'
  /** Too many requests (YouTube or the server). Transient. */
  | 'rateLimitExceeded'
  /** The sign-in ended (expired, revoked, server restarted). Sign in again. */
  | 'authError'
  /** YouTube or the server failed. Transient. */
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
  /** YouTube's reason code, when the server passed one on (forbidden). */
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

const REASONS: Record<UnsubError['error'], YouTubeErrorReason> = {
  auth: 'authError',
  quota: 'quotaExceeded',
  account_limit: 'accountLimit',
  rate_limited: 'rateLimitExceeded',
  backend: 'backendError',
  forbidden: 'other',
  not_listed: 'authError',
  bad_request: 'other',
}

async function toError(res: Response): Promise<YouTubeApiError> {
  let body: Partial<UnsubError> = {}
  try {
    body = (await res.json()) as Partial<UnsubError>
  } catch {
    // Not our JSON (a proxy's error page): classify by status.
  }
  const code = body.error
  if (code && code in REASONS) return new YouTubeApiError(REASONS[code], res.status, body.reason)
  if (res.status === 401) return new YouTubeApiError('authError', res.status)
  if (res.status === 429) return new YouTubeApiError('rateLimitExceeded', res.status)
  if (res.status >= 500) return new YouTubeApiError('backendError', res.status)
  return new YouTubeApiError('other', res.status)
}

async function post(
  fetchFn: FetchFn,
  path: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<unknown> {
  let res: Response
  try {
    res = await fetchFn(
      cloudUrl(path),
      cloudInit({
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      }),
    )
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
  const j = (await res.json().catch(() => null)) as { version?: unknown } | null
  if (!j || j.version !== CLOUD_API_VERSION) throw new YouTubeApiError('backendError', res.status)
  return j
}

/** The signed-in account's subscriptions (channel IDs). The server keeps the subscription IDs. */
export async function listMySubscriptions(
  fetchFn: FetchFn = defaultFetch,
  signal?: AbortSignal,
): Promise<Set<string>> {
  const j = (await post(fetchFn, CLOUD_PATHS.subscriptions, {}, signal)) as SubscriptionsResponse
  return new Set(Array.isArray(j.channelIds) ? j.channelIds : [])
}

/**
 * Unsubscribes the signed-in account from a channel. `not_subscribed`: it was not (any more).
 * Costs 50 units when YouTube is called.
 */
export async function deleteSubscription(
  channelId: string,
  fetchFn: FetchFn = defaultFetch,
  signal?: AbortSignal,
): Promise<UnsubscribeResponse['result']> {
  const j = (await post(
    fetchFn,
    CLOUD_PATHS.unsubscribe,
    { channelId },
    signal,
  )) as Partial<UnsubscribeResponse>
  return j.result === 'not_subscribed' ? 'not_subscribed' : 'done'
}

/** Units for one run: list pages + 50 per delete. */
export function estimateQuota(subscriptionCount: number, deletes: number): number {
  return Math.max(1, Math.ceil(subscriptionCount / 50)) + DELETE_COST * deletes
}

export const DAILY_QUOTA = 10_000
