// YouTube enrichment with an on-disk cache and a per-Pacific-day quota ledger.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { RECENT_UPLOADS } from '../src/lib/analysis.ts'
import type { ChannelEnrichment, UploadedVideo } from '../src/lib/analysis.ts'
import {
  classifyError,
  fetchChannels,
  fetchUploads,
  fetchVideoDurations,
  fetchVideoStats,
} from './youtube.ts'
import type { FetchFn } from './youtube.ts'

export const CHANNEL_TTL_MS = 7 * 86400_000
export const NULL_VIDEO_TTL_MS = 30 * 86400_000
const DAY_MS = 86400_000

/**
 * Bumped when channels.list starts storing new fields, so older cache entries are re-listed.
 * 2: handle, description.
 */
export const CHANNEL_SCHEMA = 2

export type CachedChannel = ChannelEnrichment & {
  /** CHANNEL_SCHEMA of the channels.list data. */
  v?: number
  /** Time of the uploads playlist fetch. */
  uploadsAt?: number
  /** Time of the videos.list call for recentUploads (views, durations). */
  statsAt?: number
}

/** Cache entry → the public part (drops bookkeeping fields). */
export function toEnrichment(c: CachedChannel): ChannelEnrichment {
  const out: CachedChannel = { ...c }
  delete out.v
  delete out.uploadsAt
  delete out.statsAt
  // uploads90d/365d are counted relative to the uploads fetch time
  out.fetchedAt = c.uploadsAt ?? c.fetchedAt
  return out
}

export interface YtCache {
  version: 1
  channels: Record<string, CachedChannel>
  /** d = seconds, null = the API has no such video; at = fetch time. */
  videos: Record<string, { d: number | null; at: number }>
  /** Quota units spent on `day` (Pacific time, YYYY-MM-DD). */
  quota: { day: string; units: number }
}

export const MSG_QUOTA = '오늘 할당량을 다 썼습니다. 내일(태평양 시간 자정 이후) 이어서 받습니다.'
export const MSG_KEY =
  'API 키가 올바르지 않거나 YouTube Data API v3가 켜져 있지 않습니다. private/config.json의 apiKey를 확인하세요.'
export const MSG_NETWORK = '네트워크 오류로 중단했습니다. 잠시 후 다시 시도합니다.'

const pacificFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** The quota day (YYYY-MM-DD in America/Los_Angeles) that `ms` falls in. */
export function pacificDay(ms: number): string {
  return pacificFmt.format(new Date(ms))
}

export function emptyCache(now: number): YtCache {
  return { version: 1, channels: {}, videos: {}, quota: { day: pacificDay(now), units: 0 } }
}

export function unitsToday(cache: YtCache, now: number): number {
  return cache.quota.day === pacificDay(now) ? cache.quota.units : 0
}

function addUnits(cache: YtCache, now: number, n: number) {
  const day = pacificDay(now)
  if (cache.quota.day !== day) cache.quota = { day, units: 0 }
  cache.quota.units += n
}

export async function loadCache(file: string, now: number): Promise<YtCache> {
  try {
    const c = JSON.parse(await readFile(file, 'utf8')) as YtCache
    if (c?.version === 1 && c.channels && c.videos && c.quota) return c
  } catch {
    // missing or corrupt: start over (data is re-fetchable)
  }
  return emptyCache(now)
}

let tmpCounter = 0

/** Atomic JSON write: tmp file in the same folder, then rename. */
export async function writeFileAtomic(file: string, data: string | Uint8Array): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${tmpCounter++}.tmp`
  await writeFile(tmp, data)
  await rename(tmp, file)
}

export function saveCache(file: string, cache: YtCache): Promise<void> {
  return writeFileAtomic(file, JSON.stringify(cache))
}

const channelFresh = (c: CachedChannel | undefined, now: number) =>
  !!c && (c.found === false || c.v === CHANNEL_SCHEMA) && now - c.fetchedAt < CHANNEL_TTL_MS
const uploadsFresh = (c: CachedChannel | undefined, now: number) =>
  !!c &&
  c.uploadsAt !== undefined &&
  c.recentUploads !== undefined &&
  now - c.uploadsAt < CHANNEL_TTL_MS
/** Views/durations of recentUploads are as new as the uploads list. */
const statsFresh = (c: CachedChannel | undefined) =>
  !!c &&
  (c.recentUploads?.length === 0 ||
    (c.statsAt !== undefined && c.uploadsAt !== undefined && c.statsAt >= c.uploadsAt))
const videoFresh = (v: YtCache['videos'][string] | undefined, now: number) =>
  !!v && (v.d !== null || now - v.at < NULL_VIDEO_TTL_MS)

export interface PendingWork {
  channelsToList: string[]
  uploadsToFetch: string[]
  /** Channels whose recentUploads still need views/durations (includes uploadsToFetch). */
  statsToFetch: string[]
  videosToFetch: string[]
  pendingChannels: number
  pendingVideos: number
}

/** What still has to be fetched, given the cache. Order of the inputs is kept. */
export function pendingWork(
  cache: YtCache,
  channelIds: string[],
  videoIds: string[],
  now: number,
): PendingWork {
  const channelsToList = channelIds.filter((id) => !channelFresh(cache.channels[id], now))
  const listed = new Set(channelsToList)
  const uploadsToFetch = channelIds.filter((id) => {
    const c = cache.channels[id]
    if (listed.has(id)) return true
    return c?.found !== false && !uploadsFresh(c, now)
  })
  const uploading = new Set(uploadsToFetch)
  const statsToFetch = channelIds.filter(
    (id) =>
      uploading.has(id) || (cache.channels[id]?.found !== false && !statsFresh(cache.channels[id])),
  )
  const pendingChannels = new Set([...channelsToList, ...uploadsToFetch, ...statsToFetch]).size
  const videosToFetch = videoIds.filter((id) => !videoFresh(cache.videos[id], now))
  return {
    channelsToList,
    uploadsToFetch,
    statsToFetch,
    videosToFetch,
    pendingChannels,
    pendingVideos: videosToFetch.length,
  }
}

export interface EnrichProgress {
  phase: 'channels' | 'uploads' | 'recent' | 'videos'
  done: number
  total: number
}

export interface EnrichOptions {
  apiKey: string
  cache: YtCache
  cacheFile: string
  channelIds: string[]
  /** Most useful first. */
  videoIds: string[]
  dailyQuota: number
  fetch?: FetchFn
  now?: () => number
  onProgress?: (p: EnrichProgress) => void
  concurrency?: number
  /** Save the cache after this many requests (default 25). */
  saveEvery?: number
}

export interface EnrichResult {
  /** Korean message when the run stopped early. */
  error?: string
  /** Number of API requests made. */
  requests: number
}

function chunk<T>(a: T[], n: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n))
  return out
}

/** Fetches what is missing; mutates and persists `cache`. Never throws on API/network errors. */
export async function runEnrichment(o: EnrichOptions): Promise<EnrichResult> {
  const fetchFn = o.fetch ?? fetch
  const nowFn = o.now ?? Date.now
  const concurrency = Math.min(o.concurrency ?? 4, 4)
  const saveEvery = o.saveEvery ?? 25
  const cache = o.cache
  let error: string | undefined
  let requests = 0
  let saveChain: Promise<void> = Promise.resolve()
  let sinceSave = 0

  const save = () => {
    saveChain = saveChain.then(() => saveCache(o.cacheFile, cache)).catch(() => {})
    return saveChain
  }
  const stopped = () => error !== undefined

  /** Reserves one unit; false (and sets the error) when today's budget is used up. */
  const reserve = (): boolean => {
    if (stopped()) return false
    const now = nowFn()
    if (unitsToday(cache, now) + 1 > o.dailyQuota) {
      error = MSG_QUOTA
      return false
    }
    addUnits(cache, now, 1)
    requests++
    if (++sinceSave >= saveEvery) {
      sinceSave = 0
      void save()
    }
    return true
  }

  const fail = (e: unknown) => {
    const kind = classifyError(e)
    if (kind === 'quota') {
      // The server says the real quota is gone: stop for the rest of the (Pacific) day.
      const now = nowFn()
      addUnits(cache, now, 0)
      cache.quota.units = Math.max(cache.quota.units, o.dailyQuota)
      error = MSG_QUOTA
    } else if (kind === 'key') error = MSG_KEY
    else if (kind === 'network') error = MSG_NETWORK
    else
      error = `YouTube API 오류로 중단했습니다 (${(e as { reason?: string }).reason ?? '알 수 없음'}).`
  }

  async function pool<T>(items: T[], fn: (item: T) => Promise<void>) {
    let i = 0
    const worker = async () => {
      while (!stopped() && i < items.length) await fn(items[i++])
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker))
  }

  const pending = pendingWork(cache, o.channelIds, o.videoIds, nowFn())

  // 1. channels.list (cheap, 50 per unit)
  {
    const batches = chunk(pending.channelsToList, 50)
    let done = 0
    await pool(batches, async (ids) => {
      if (!reserve()) return
      try {
        const found = await fetchChannels(ids, o.apiKey, fetchFn)
        const t = nowFn()
        for (const id of ids) {
          const item = found.get(id)
          if (!item) {
            cache.channels[id] = { found: false, fetchedAt: t, v: CHANNEL_SCHEMA }
            continue
          }
          const s = item.statistics
          const subs = s && !s.hiddenSubscriberCount ? Number(s.subscriberCount) : NaN
          const videos = Number(s?.videoCount)
          const created = Date.parse(item.snippet?.publishedAt ?? '')
          const th = item.snippet?.thumbnails
          const handle = item.snippet?.customUrl
          const description = item.snippet?.description?.trim()
          cache.channels[id] = {
            ...cache.channels[id],
            v: CHANNEL_SCHEMA,
            found: true,
            thumbnailUrl: th?.medium?.url ?? th?.default?.url,
            handle: handle ? (handle.startsWith('@') ? handle : `@${handle}`) : undefined,
            description: description || undefined,
            subscriberCount: Number.isFinite(subs) ? subs : undefined,
            videoCount: Number.isFinite(videos) ? videos : undefined,
            createdAt: Number.isFinite(created) ? created : undefined,
            fetchedAt: t,
          }
        }
        done += ids.length
        o.onProgress?.({ phase: 'channels', done, total: pending.channelsToList.length })
      } catch (e) {
        fail(e)
      }
    })
  }

  // 2. uploads playlist per channel
  if (!stopped()) {
    const now0 = nowFn()
    const todo = o.channelIds.filter(
      (id) => cache.channels[id]?.found !== false && !uploadsFresh(cache.channels[id], now0),
    )
    let done = 0
    await pool(todo, async (id) => {
      if (!reserve()) return
      try {
        const uploads = await fetchUploads(id, o.apiKey, fetchFn)
        const t = nowFn()
        const prev = cache.channels[id] ?? { found: true, fetchedAt: t }
        if (uploads === null || uploads.length === 0) {
          cache.channels[id] = {
            ...prev,
            lastUploadAt: null,
            uploads90d: 0,
            uploads365d: 0,
            recentUploads: [],
            uploadsAt: t,
          }
        } else {
          const times = uploads.map((u) => u.publishedAt)
          cache.channels[id] = {
            ...prev,
            lastUploadAt: Math.max(...times),
            uploads90d: times.filter((x) => x >= t - 90 * DAY_MS).length,
            uploads365d: times.filter((x) => x >= t - 365 * DAY_MS).length,
            recentUploads: uploads.slice(0, RECENT_UPLOADS),
            uploadsAt: t,
          }
        }
        o.onProgress?.({ phase: 'uploads', done: ++done, total: todo.length })
      } catch (e) {
        fail(e)
      }
    })
  }

  // 3. views and durations of the newest uploads (shown on the card)
  if (!stopped()) {
    const todo = o.channelIds.filter((id) => {
      const c = cache.channels[id]
      return c?.found !== false && !!c?.recentUploads?.length && !statsFresh(c)
    })
    const remaining = new Map<string, number>()
    const pairs: { ch: string; vid: string }[] = []
    for (const ch of todo) {
      const vids = cache.channels[ch].recentUploads!.map((u) => u.id)
      remaining.set(ch, vids.length)
      for (const vid of vids) pairs.push({ ch, vid })
    }
    const batches = chunk(pairs, 50)
    let done = 0
    await pool(batches, async (batch) => {
      if (!reserve()) return
      try {
        const found = await fetchVideoStats(
          batch.map((p) => p.vid),
          o.apiKey,
          fetchFn,
        )
        const t = nowFn()
        for (const { ch, vid } of batch) {
          const c = cache.channels[ch]
          const st = found.get(vid)
          if (st) {
            c.recentUploads = c.recentUploads!.map((u): UploadedVideo =>
              u.id !== vid
                ? u
                : {
                    ...u,
                    ...(st.viewCount !== undefined ? { viewCount: st.viewCount } : {}),
                    ...(st.durationSec !== null ? { durationSec: st.durationSec } : {}),
                  },
            )
            cache.videos[vid] = { d: st.durationSec, at: t }
          }
          const left = remaining.get(ch)! - 1
          remaining.set(ch, left)
          if (left === 0) {
            c.statsAt = t
            done++
          }
        }
        o.onProgress?.({ phase: 'recent', done, total: todo.length })
      } catch (e) {
        fail(e)
      }
    })
  }

  // 4. video durations
  if (!stopped()) {
    // Some were already filled by step 3 (watched videos among the newest uploads).
    const now3 = nowFn()
    const todo = pending.videosToFetch.filter((id) => !videoFresh(cache.videos[id], now3))
    const batches = chunk(todo, 50)
    let done = 0
    await pool(batches, async (ids) => {
      if (!reserve()) return
      try {
        const found = await fetchVideoDurations(ids, o.apiKey, fetchFn)
        const t = nowFn()
        for (const id of ids) cache.videos[id] = { d: found.get(id) ?? null, at: t }
        done += ids.length
        o.onProgress?.({ phase: 'videos', done, total: todo.length })
      } catch (e) {
        fail(e)
      }
    })
  }

  await save()
  return { error, requests }
}
