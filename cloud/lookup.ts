// Cached lookups of public channel and video data. The field mapping and freshness rules follow
// channel-cache.ts; nothing is kept or served past MAX_AGE_MS.
import { RECENT_UPLOADS } from '../src/lib/analysis.ts'
import type { ChannelEnrichment } from '../src/lib/analysis.ts'
import type { CloudErrorCode } from '../src/lib/cloud-api.ts'
import {
  CHANNEL_SCHEMA,
  CHANNEL_TTL_MS,
  NULL_VIDEO_TTL_MS,
  pacificDay,
  toEnrichment,
} from './channel-cache.ts'
import type { CachedChannel } from './channel-cache.ts'
import {
  classifyError,
  fetchChannels,
  fetchUploads,
  fetchVideoDurations,
  fetchVideoStats,
  YtError,
} from './youtube.ts'
import type { FetchFn } from './youtube.ts'
import type { Store, VideoRow } from './store.ts'

const DAY_MS = 86400_000
/** YouTube API policy: stored public data is refreshed or deleted within 30 days. */
export const MAX_AGE_MS = 30 * DAY_MS
const BATCH = 50
const UPLOAD_CONCURRENCY = 6
const TIMEOUT_MS = 10_000
/** A request gives up after this many unexplained YouTube errors. */
const MAX_FAILURES = 3

/** Reserves one quota unit for the current request; returns why not when refused. */
export type Spend = () => CloudErrorCode | null

export interface ChannelsResult {
  channels: Record<string, ChannelEnrichment>
  pending: string[]
  error?: CloudErrorCode
}

export interface VideosResult {
  durations: Record<string, number | null>
  pending: string[]
  error?: CloudErrorCode
}

export interface Lookup {
  channels(ids: string[], spend: Spend): Promise<ChannelsResult>
  videos(ids: string[], spend: Spend): Promise<VideosResult>
}

export interface LookupOptions {
  store: Store
  apiKey: string
  dailyQuota: number
  fetch: FetchFn
  now: () => number
  /** Gets the kind and reason of a YouTube failure (never ids or messages). */
  warn?: (line: string) => void
}

function chunk<T>(a: T[], n: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n))
  return out
}

type Flights = Map<string, Promise<CloudErrorCode | undefined>>

/**
 * Fetches the ids that are not fresh, sharing work already in flight for another request. When
 * that request stopped because of its own client's limit, the ids are fetched for this one.
 */
async function coalesce(
  ids: string[],
  flights: Flights,
  isFresh: (id: string) => boolean,
  fetchMissing: (ids: string[]) => Promise<CloudErrorCode | undefined>,
): Promise<CloudErrorCode | undefined> {
  const start = async (mine: string[]) => {
    const flight = fetchMissing(mine)
    for (const id of mine) flights.set(id, flight)
    try {
      return await flight
    } finally {
      for (const id of mine) if (flights.get(id) === flight) flights.delete(id)
    }
  }

  const mine: string[] = []
  const theirs: { id: string; flight: Promise<CloudErrorCode | undefined> }[] = []
  for (const id of ids) {
    if (isFresh(id)) continue
    const flight = flights.get(id)
    if (flight) theirs.push({ id, flight })
    else mine.push(id)
  }
  let error = mine.length ? await start(mine) : undefined

  const retry: string[] = []
  for (const { id, flight } of theirs) {
    const code = await flight
    if (isFresh(id)) continue
    if (code === 'rate_limited') retry.push(id)
    else error ??= code
  }
  if (retry.length) error = (await start(retry)) ?? error
  return error
}

export function createLookup(o: LookupOptions): Lookup {
  const { store, apiKey, now } = o
  const fetchFn: FetchFn = (input, init) =>
    o.fetch(input, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  const channelFlights: Flights = new Map()
  const videoFlights: Flights = new Map()

  /** Runs one request's YouTube calls until the budget or YouTube says stop. */
  function session(spend: Spend) {
    let error: CloudErrorCode | undefined
    let stopped = false
    let failures = 0
    const call = async (fn: () => Promise<void>) => {
      if (stopped) return
      const denied = spend()
      if (denied) {
        error = denied
        stopped = true
        return
      }
      try {
        await fn()
      } catch (e) {
        if (!(e instanceof YtError)) throw e
        const kind = classifyError(e)
        o.warn?.(`youtube error: ${kind} (${e.status} ${e.reason})`)
        if (kind === 'quota') {
          store.exhaust(pacificDay(now()), o.dailyQuota)
          store.markOut(pacificDay(now()))
          error = 'quota'
          stopped = true
        } else {
          error ??= 'unavailable'
          if (kind === 'key' || kind === 'network' || ++failures >= MAX_FAILURES) stopped = true
        }
      }
    }
    return { call, error: () => error }
  }

  const listFresh = (c: CachedChannel | undefined) =>
    !!c && (c.found === false || c.v === CHANNEL_SCHEMA) && now() - c.fetchedAt < CHANNEL_TTL_MS
  const uploadsFresh = (c: CachedChannel) =>
    c.uploadsAt !== undefined &&
    c.recentUploads !== undefined &&
    now() - c.uploadsAt < CHANNEL_TTL_MS
  /** Views/durations of recentUploads are as new as the uploads list. */
  const statsFresh = (c: CachedChannel) =>
    c.recentUploads?.length === 0 ||
    (c.statsAt !== undefined && c.uploadsAt !== undefined && c.statsAt >= c.uploadsAt)
  const channelComplete = (id: string) => {
    const c = store.getChannel(id)
    return !!c && listFresh(c) && (c.found === false || (uploadsFresh(c) && statsFresh(c)))
  }
  const videoFresh = (v: VideoRow | undefined) =>
    !!v && now() - v.at < (v.d === null ? NULL_VIDEO_TTL_MS : MAX_AGE_MS)

  async function listChannels(ids: string[]) {
    const found = await fetchChannels(ids, apiKey, fetchFn)
    const t = now()
    for (const id of ids) {
      const item = found.get(id)
      if (!item) {
        store.putChannel(id, { found: false, fetchedAt: t, v: CHANNEL_SCHEMA })
        continue
      }
      const s = item.statistics
      const subs = s && !s.hiddenSubscriberCount ? Number(s.subscriberCount) : NaN
      const videos = Number(s?.videoCount)
      const created = Date.parse(item.snippet?.publishedAt ?? '')
      const th = item.snippet?.thumbnails
      const handle = item.snippet?.customUrl
      const description = item.snippet?.description?.trim()
      store.putChannel(id, {
        ...store.getChannel(id),
        v: CHANNEL_SCHEMA,
        found: true,
        thumbnailUrl: th?.medium?.url ?? th?.default?.url,
        handle: handle ? (handle.startsWith('@') ? handle : `@${handle}`) : undefined,
        description: description || undefined,
        subscriberCount: Number.isFinite(subs) ? subs : undefined,
        videoCount: Number.isFinite(videos) ? videos : undefined,
        createdAt: Number.isFinite(created) ? created : undefined,
        fetchedAt: t,
      })
    }
  }

  async function listUploads(id: string) {
    const uploads = await fetchUploads(id, apiKey, fetchFn)
    const prev = store.getChannel(id)
    if (!prev) return
    const t = now()
    const times = (uploads ?? []).map((u) => u.publishedAt)
    store.putChannel(id, {
      ...prev,
      lastUploadAt: times.length ? Math.max(...times) : null,
      uploads90d: times.filter((x) => x >= t - 90 * DAY_MS).length,
      uploads365d: times.filter((x) => x >= t - 365 * DAY_MS).length,
      recentUploads: (uploads ?? []).slice(0, RECENT_UPLOADS),
      uploadsAt: t,
    })
  }

  async function fetchChannelData(
    ids: string[],
    spend: Spend,
  ): Promise<CloudErrorCode | undefined> {
    const s = session(spend)

    // 1. channels.list (1 unit per 50)
    for (const batch of chunk(
      ids.filter((id) => !listFresh(store.getChannel(id))),
      BATCH,
    )) {
      await s.call(() => listChannels(batch))
    }

    // 2. uploads playlist (1 unit per channel)
    const todo = ids.filter((id) => {
      const c = store.getChannel(id)
      return !!c && c.found !== false && !uploadsFresh(c)
    })
    let next = 0
    const worker = async () => {
      while (next < todo.length) {
        const id = todo[next++]
        await s.call(() => listUploads(id))
      }
    }
    await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, todo.length) }, worker))

    // 3. views and durations of the newest uploads (1 unit per 50 videos)
    const pairs: { ch: string; vid: string }[] = []
    const left = new Map<string, number>()
    for (const ch of ids) {
      const c = store.getChannel(ch)
      if (!c || c.found === false || !c.recentUploads?.length || statsFresh(c)) continue
      left.set(ch, c.recentUploads.length)
      for (const u of c.recentUploads) pairs.push({ ch, vid: u.id })
    }
    for (const batch of chunk(pairs, BATCH)) {
      await s.call(async () => {
        const found = await fetchVideoStats(
          batch.map((p) => p.vid),
          apiKey,
          fetchFn,
        )
        const t = now()
        for (const { ch, vid } of batch) {
          const c = store.getChannel(ch)
          if (!c) continue
          const st = found.get(vid)
          if (st) {
            c.recentUploads = c.recentUploads?.map((u) =>
              u.id !== vid
                ? u
                : {
                    ...u,
                    ...(st.viewCount !== undefined ? { viewCount: st.viewCount } : {}),
                    ...(st.durationSec !== null ? { durationSec: st.durationSec } : {}),
                  },
            )
            store.putVideo(vid, { d: st.durationSec, at: t })
          }
          left.set(ch, left.get(ch)! - 1)
          if (left.get(ch) === 0) c.statsAt = t
          store.putChannel(ch, c)
        }
      })
    }
    return s.error()
  }

  async function fetchVideoData(ids: string[], spend: Spend): Promise<CloudErrorCode | undefined> {
    const s = session(spend)
    // An earlier batch of another request may have filled some of these meanwhile.
    for (const batch of chunk(
      ids.filter((id) => !videoFresh(store.getVideo(id))),
      BATCH,
    )) {
      await s.call(async () => {
        const found = await fetchVideoDurations(batch, apiKey, fetchFn)
        const t = now()
        for (const id of batch) store.putVideo(id, { d: found.get(id) ?? null, at: t })
      })
    }
    return s.error()
  }

  /** Data too old to show is dropped; the rest may be shown while it waits for a refresh. */
  function partial(c: CachedChannel): CachedChannel | undefined {
    if (now() - c.fetchedAt >= MAX_AGE_MS) return undefined
    if (c.uploadsAt === undefined || now() - c.uploadsAt < MAX_AGE_MS) return c
    const out = { ...c }
    delete out.lastUploadAt
    delete out.uploads90d
    delete out.uploads365d
    delete out.recentUploads
    delete out.uploadsAt
    delete out.statsAt
    return out
  }

  return {
    async channels(ids, spend) {
      const error = await coalesce(ids, channelFlights, channelComplete, (m) =>
        fetchChannelData(m, spend),
      )
      const channels: Record<string, ChannelEnrichment> = {}
      const pending: string[] = []
      for (const id of ids) {
        const done = channelComplete(id)
        const c = store.getChannel(id)
        const shown = c && (done ? c : partial(c))
        if (shown) channels[id] = toEnrichment(shown)
        if (!done) pending.push(id)
      }
      return { channels, pending, ...(pending.length ? { error: error ?? 'unavailable' } : {}) }
    },

    async videos(ids, spend) {
      const error = await coalesce(
        ids,
        videoFlights,
        (id) => videoFresh(store.getVideo(id)),
        (m) => fetchVideoData(m, spend),
      )
      const durations: Record<string, number | null> = {}
      const pending: string[] = []
      for (const id of ids) {
        const v = store.getVideo(id)
        if (videoFresh(v)) durations[id] = v!.d
        else pending.push(id)
      }
      return { durations, pending, ...(pending.length ? { error: error ?? 'unavailable' } : {}) }
    },
  }
}
