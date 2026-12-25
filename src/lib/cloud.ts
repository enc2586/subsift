/**
 * Browser side of the hosted server (cloud/): detects hosted mode and looks up public channel
 * details and video lengths by ID. Only IDs are sent; the watch history stays on the device.
 * DOM-free and IndexedDB-free so it runs in Node tests; persistence is in cloud-sync.svelte.ts.
 */
import type { ChannelEnrichment } from './analysis'
import { msg } from './i18n/msg'
import type { Msg } from './i18n/msg'
import {
  ADS_OFF,
  CHANNEL_ID_RE,
  CLOUD_API_VERSION,
  CLOUD_PATHS,
  MAX_CHANNEL_IDS,
  MAX_VIDEO_IDS,
  VIDEO_ID_RE,
} from './cloud-api'
import type {
  AdsConfig,
  ChannelsResponse,
  CloudConfig,
  CloudErrorCode,
  QuotaStatus,
  VideosResponse,
} from './cloud-api'
import type { WatchEvent } from './types'
import { cloudInit, cloudUrl } from './cloud-url'

export type FetchFn = typeof fetch

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

function parseAds(v: unknown): AdsConfig {
  if (!isObj(v) || v.enabled !== true) return ADS_OFF
  const provider = v.provider === 'adsense' || v.provider === 'adfit' ? v.provider : 'none'
  const frameOrigin = typeof v.frameOrigin === 'string' ? v.frameOrigin : ''
  if (provider === 'none' || !/^https:\/\//.test(frameOrigin)) return ADS_OFF
  const slots: AdsConfig['slots'] = {}
  if (isObj(v.slots)) {
    for (const [k, s] of Object.entries(v.slots)) {
      if (!['summary', 'result', 'insights'].includes(k) || !isObj(s)) continue
      const { unit, width, height } = s
      if (typeof unit !== 'string' || typeof width !== 'number' || typeof height !== 'number')
        continue
      slots[k as keyof AdsConfig['slots']] = { unit, width, height }
    }
  }
  return {
    enabled: true,
    provider,
    client: typeof v.client === 'string' ? v.client : '',
    frameOrigin,
    slots,
  }
}

declare const __PUBLIC_ORIGIN__: string

/** The public build's origin (SUBSIFT_PUBLIC_ORIGIN, build/hosting.ts); '' in other builds. */
export const PUBLIC_ORIGIN: string = typeof __PUBLIC_ORIGIN__ === 'string' ? __PUBLIC_ORIGIN__ : ''

/**
 * Whether to tell the user the server is not answering. A public build (its public or API origin
 * set) always has a server, so no config there means a broken deployment or an outage (the API
 * host down, a CORS mistake, Cloudflare Pages giving index.html for api/v1/config). Other builds
 * (dev server, a folder on disk) run without one.
 */
export function cloudUnreachable(config: CloudConfig | null, hostedOrigin: string): boolean {
  return config === null && hostedOrigin !== ''
}

/** The hosted server's config, or null when this is not the hosted app (e.g. the dev server). */
export async function getCloudConfig(
  fetchFn: FetchFn = fetch,
  timeoutMs = 4000,
): Promise<CloudConfig | null> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetchFn(
      cloudUrl(CLOUD_PATHS.config),
      cloudInit({ signal: ctl.signal, cache: 'no-store' }),
    )
    if (!res.ok || !/json/i.test(res.headers.get('content-type') ?? '')) return null
    const j: unknown = await res.json()
    if (!isObj(j) || j.version !== CLOUD_API_VERSION) return null
    return {
      version: CLOUD_API_VERSION,
      enrichment: j.enrichment === true,
      bulkUnsubscribe: j.bulkUnsubscribe === true,
      ...(j.oauthTesting === true ? { oauthTesting: true } : {}),
      ads: parseAds(j.ads),
      ...(typeof j.supportUrl === 'string' && /^https:\/\//.test(j.supportUrl)
        ? { supportUrl: j.supportUrl }
        : {}),
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export class CloudError extends Error {
  readonly code: CloudErrorCode
  /** Seconds to wait before asking again (429 Retry-After). */
  readonly retryAfter?: number
  constructor(code: CloudErrorCode, message: string = code, retryAfter?: number) {
    super(message)
    this.name = 'CloudError'
    this.code = code
    this.retryAfter = retryAfter
  }
}

async function post<T>(path: string, ids: string[], fetchFn: FetchFn, signal?: AbortSignal) {
  let res: Response
  try {
    res = await fetchFn(
      cloudUrl(path),
      cloudInit({
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids }),
        signal,
      }),
    )
  } catch (e) {
    if (signal?.aborted) throw e
    throw new CloudError('unavailable', 'network error')
  }
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    // non-JSON
  }
  if (res.status === 429) {
    const ra = Number(res.headers.get('retry-after'))
    throw new CloudError('rate_limited', 'rate_limited', Number.isFinite(ra) && ra > 0 ? ra : 10)
  }
  if (!res.ok || !isObj(body) || body.version !== CLOUD_API_VERSION)
    throw new CloudError('unavailable', `HTTP ${res.status}`)
  return body as T
}

export function lookupChannels(ids: string[], fetchFn: FetchFn = fetch, signal?: AbortSignal) {
  return post<ChannelsResponse>(CLOUD_PATHS.channels, ids, fetchFn, signal)
}

export function lookupVideos(ids: string[], fetchFn: FetchFn = fetch, signal?: AbortSignal) {
  return post<VideosResponse>(CLOUD_PATHS.videos, ids, fetchFn, signal)
}

/** What the app already knows from earlier runs (ImportMeta.cloud / videoDurations). */
export interface CloudCache {
  channels: Record<string, ChannelEnrichment>
  durations: Record<string, number | null>
}

/** A channel entry is complete once its uploads were fetched (or the channel is gone). */
export const channelComplete = (c: ChannelEnrichment | undefined): boolean =>
  !!c && (c.found === false || c.recentUploads !== undefined)

/** YouTube API policy: stored API data is refreshed (or dropped) within 30 days. */
export const CLOUD_TTL_MS = 30 * 86_400_000

const channelFresh = (c: ChannelEnrichment | undefined, now: number) =>
  channelComplete(c) && now - c!.fetchedAt < CLOUD_TTL_MS

/**
 * IDs to look up, most useful first. Channels: in the given (deck) order. Videos: those of
 * subscribed channels first, newest watch first, then other channels' videos from the last 365
 * days (내 시청 통계 sums lengths over that year), unique. Older videos of channels the user does
 * not subscribe to are skipped: on a heavy history they would cost as much shared quota as
 * everything else together, for an older format split in the statistics only.
 */
export function planLookups(
  channelIds: string[],
  events: WatchEvent[],
  cache: CloudCache,
  now: number = Date.now(),
): { channels: string[]; videos: string[] } {
  const channels = [...new Set(channelIds)].filter(
    (id) => CHANNEL_ID_RE.test(id) && !channelFresh(cache.channels[id], now),
  )
  const subscribed = new Set(channelIds)
  const sorted = [...events].sort((a, b) => b.watchedAt - a.watchedAt)
  const since = (sorted[0]?.watchedAt ?? 0) - 365 * 86_400_000
  const seen = new Set<string>()
  const first: string[] = []
  const rest: string[] = []
  for (const e of sorted) {
    const v = e.videoId
    if (v === null || seen.has(v)) continue
    seen.add(v)
    if (!VIDEO_ID_RE.test(v) || v in cache.durations) continue
    if (subscribed.has(e.channelId)) first.push(v)
    else if (e.watchedAt > since) rest.push(v)
  }
  return { channels, videos: [...first, ...rest] }
}

export interface EnrichProgress {
  phase: 'channels' | 'videos'
  done: number
  total: number
}

export interface EnrichRunResult {
  /** New entries only (merge into the cache). */
  channels: Record<string, ChannelEnrichment>
  durations: Record<string, number | null>
  pendingChannels: number
  pendingVideos: number
  /** Why the run stopped early, if it did. */
  error?: CloudErrorCode
}

export interface EnrichDeps {
  fetchFn?: FetchFn
  signal?: AbortSignal
  onProgress?: (p: EnrichProgress) => void
  /** Called after each channel batch (show thumbnails as they arrive). */
  onChannels?: (batch: Record<string, ChannelEnrichment>) => void | Promise<void>
  /** Waits (tests pass a fake). */
  sleep?: (ms: number) => Promise<void>
}

/** Short rate-limit waits are retried this many times per request; longer ones end the run. */
const RETRIES = 4
const MAX_WAIT_S = 90

export const realSleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve()
      return
    }
    const onAbort = () => {
      clearTimeout(t)
      resolve()
    }
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })

/** Calls `fn`, waiting out short 429s (the server allows a burst per minute). */
async function withRetry<T>(fn: () => Promise<T>, deps: EnrichDeps): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn()
    } catch (e) {
      const wait = e instanceof CloudError && e.code === 'rate_limited' ? e.retryAfter : undefined
      if (wait === undefined || wait > MAX_WAIT_S || attempt >= RETRIES || deps.signal?.aborted)
        throw e
      await (deps.sleep ? deps.sleep(wait * 1000) : realSleep(wait * 1000, deps.signal))
    }
  }
}

function chunk<T>(a: T[], n: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n))
  return out
}

/**
 * Looks up everything `planLookups` returns. Stops at the first quota/rate-limit/unavailable
 * answer and reports the rest as pending; the next run picks up where this one stopped.
 */
export async function runLookups(
  plan: { channels: string[]; videos: string[] },
  deps: EnrichDeps = {},
): Promise<EnrichRunResult> {
  const fetchFn = deps.fetchFn ?? fetch
  const out: EnrichRunResult = {
    channels: {},
    durations: {},
    pendingChannels: plan.channels.length,
    pendingVideos: plan.videos.length,
  }
  const stop = (code: CloudErrorCode) => (out.error ??= code)

  let done = 0
  for (const ids of chunk(plan.channels, MAX_CHANNEL_IDS)) {
    if (out.error || deps.signal?.aborted) break
    try {
      const r = await withRetry(() => lookupChannels(ids, fetchFn, deps.signal), deps)
      const batch: Record<string, ChannelEnrichment> = {}
      for (const id of ids) {
        const c = r.channels[id]
        if (!c) continue
        batch[id] = c
        out.channels[id] = c
        if (channelComplete(c)) out.pendingChannels--
      }
      await deps.onChannels?.(batch)
      if (r.error) stop(r.error)
    } catch (e) {
      if (deps.signal?.aborted) break
      stop(e instanceof CloudError ? e.code : 'unavailable')
    }
    done += ids.length
    deps.onProgress?.({ phase: 'channels', done, total: plan.channels.length })
  }

  done = 0
  for (const ids of chunk(plan.videos, MAX_VIDEO_IDS)) {
    if (out.error || deps.signal?.aborted) break
    try {
      const r = await withRetry(() => lookupVideos(ids, fetchFn, deps.signal), deps)
      for (const id of ids) {
        if (!(id in r.durations)) continue
        out.durations[id] = r.durations[id]
        out.pendingVideos--
      }
      if (r.error) stop(r.error)
    } catch (e) {
      if (deps.signal?.aborted) break
      stop(e instanceof CloudError ? e.code : 'unavailable')
    }
    done += ids.length
    deps.onProgress?.({ phase: 'videos', done, total: plan.videos.length })
  }
  return out
}

/** Status line for a stopped run. */
export function cloudErrorMessage(code: CloudErrorCode): Msg {
  switch (code) {
    case 'quota':
      return msg('cloud.quota')
    case 'rate_limited':
      return msg('cloud.rateLimited')
    case 'unavailable':
      return msg('cloud.unavailable')
  }
}

/** Today's quota estimate (api/v1/quota), or null when the server has none or is unreachable. */
export async function getQuota(fetchFn: FetchFn = fetch): Promise<QuotaStatus | null> {
  try {
    const res = await fetchFn(cloudUrl(CLOUD_PATHS.quota), cloudInit({ cache: 'no-store' }))
    if (!res.ok) return null
    const j: unknown = await res.json()
    if (!isObj(j) || j.version !== CLOUD_API_VERSION) return null
    const { unitsLeft, dailyUnits } = j
    if (typeof unitsLeft !== 'number' || typeof dailyUnits !== 'number') return null
    return { version: CLOUD_API_VERSION, unitsLeft, dailyUnits }
  } catch {
    return null
  }
}
