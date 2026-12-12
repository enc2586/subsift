import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  MSG_KEY,
  MSG_QUOTA,
  emptyCache,
  loadCache,
  pacificDay,
  pendingWork,
  runEnrichment,
  unitsToday,
} from '../../server/enrich.ts'
import type { YtCache } from '../../server/enrich.ts'
import { parseIsoDuration } from '../../server/youtube.ts'

describe('parseIsoDuration', () => {
  it('parses common forms', () => {
    expect(parseIsoDuration('PT1H2M3S')).toBe(3723)
    expect(parseIsoDuration('PT45S')).toBe(45)
    expect(parseIsoDuration('PT10M')).toBe(600)
    expect(parseIsoDuration('P1DT2H')).toBe(93600)
    expect(parseIsoDuration('PT0S')).toBe(0)
    expect(parseIsoDuration('P0D')).toBe(0)
  })
  it('rejects garbage', () => {
    expect(parseIsoDuration('')).toBeNull()
    expect(parseIsoDuration(undefined)).toBeNull()
    expect(parseIsoDuration('P')).toBeNull()
    expect(parseIsoDuration('PT')).toBeNull()
    expect(parseIsoDuration('abc')).toBeNull()
  })
})

describe('quota bookkeeping', () => {
  it('uses the Pacific calendar day', () => {
    // 2026-12-12 07:30 UTC = 2026-12-11 23:30 PST; 08:30 UTC = 00:30 PST next day
    expect(pacificDay(Date.UTC(2026, 11, 12, 7, 30))).toBe('2026-12-11')
    expect(pacificDay(Date.UTC(2026, 11, 12, 8, 30))).toBe('2026-12-12')
  })
  it('resets units on a new Pacific day', () => {
    const t = Date.UTC(2026, 11, 12, 7, 30)
    const c = emptyCache(t)
    c.quota.units = 120
    expect(unitsToday(c, t)).toBe(120)
    expect(unitsToday(c, t + 3600_000)).toBe(0)
  })
})

const NOW = Date.UTC(2026, 11, 12, 12, 0)
const chId = (i: number) => `UC${String(i).padStart(22, '0')}`
const vidId = (i: number) => `v${String(i).padStart(10, '0')}`

interface Call {
  endpoint: string
  params: URLSearchParams
}

function fakeFetch(
  handler: (c: Call) => { status?: number; body: unknown } | 'network',
  calls: Call[] = [],
): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const u = new URL(String(input))
    const call = { endpoint: u.pathname.split('/').pop() ?? '', params: u.searchParams }
    calls.push(call)
    const r = handler(call)
    if (r === 'network') throw new TypeError('fetch failed')
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 })
  }) as typeof fetch
}

function apiError(status: number, reason: string, message = reason) {
  return { status, body: { error: { code: status, message, errors: [{ reason }] } } }
}

const okHandler = (c: Call) => {
  const ids = (c.params.get('id') ?? '').split(',').filter(Boolean)
  if (c.endpoint === 'channels') {
    return {
      body: {
        items: ids.map((id) => ({
          id,
          snippet: {
            publishedAt: '2015-01-01T00:00:00Z',
            thumbnails: { medium: { url: 'https://x/m.jpg' } },
          },
          statistics: { subscriberCount: '1000', videoCount: '50' },
        })),
      },
    }
  }
  if (c.endpoint === 'playlistItems') {
    return {
      body: {
        items: [200, 10].map((days, i) => ({
          snippet: {
            title: `Upload ${i}`,
            thumbnails: { medium: { url: `https://i.ytimg.com/vi/x${i}/mqdefault.jpg` } },
          },
          contentDetails: {
            videoId: `up-${c.params.get('playlistId')}-${i}`,
            videoPublishedAt: new Date(NOW - days * 86400_000).toISOString(),
          },
        })),
      },
    }
  }
  const withStats = c.params.get('part')!.includes('statistics')
  return {
    body: {
      items: ids.map((id) => ({
        id,
        contentDetails: { duration: 'PT1M30S' },
        ...(withStats ? { statistics: { viewCount: '12345' } } : {}),
      })),
    },
  }
}

describe('runEnrichment', () => {
  let dir: string
  let cacheFile: string
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'subsift-enrich-'))
    cacheFile = path.join(dir, 'cache', 'youtube.json')
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  const base = (over: Partial<Parameters<typeof runEnrichment>[0]> = {}) => ({
    apiKey: 'test-key',
    cache: emptyCache(NOW),
    cacheFile,
    channelIds: Array.from({ length: 120 }, (_, i) => chId(i)),
    videoIds: Array.from({ length: 130 }, (_, i) => vidId(i)),
    dailyQuota: 9000,
    now: () => NOW,
    ...over,
  })

  it('batches 50 ids per request and fills the cache', async () => {
    const calls: Call[] = []
    const o = base({ fetch: fakeFetch(okHandler, calls) })
    const r = await runEnrichment(o)
    expect(r.error).toBeUndefined()
    expect(calls.filter((c) => c.endpoint === 'channels')).toHaveLength(3) // 50+50+20
    expect(calls.filter((c) => c.endpoint === 'playlistItems')).toHaveLength(120)
    const videoCalls = calls.filter((c) => c.endpoint === 'videos')
    // 240 newest uploads (120 channels × 2) in 5 requests, then 130 watched videos in 3
    expect(videoCalls.filter((c) => c.params.get('part')!.includes('statistics'))).toHaveLength(5)
    expect(videoCalls).toHaveLength(8)
    for (const c of calls.filter((x) => x.endpoint !== 'playlistItems')) {
      expect(c.params.get('id')!.split(',').length).toBeLessThanOrEqual(50)
    }
    // only ids and the key are sent
    expect([...calls[0].params.keys()].sort()).toEqual(['id', 'key', 'maxResults', 'part'])
    const pl = calls.find((c) => c.endpoint === 'playlistItems')!
    expect(pl.params.get('playlistId')).toMatch(/^UU0+$/)
    const ch = o.cache.channels[chId(0)]
    expect(ch).toMatchObject({
      found: true,
      thumbnailUrl: 'https://x/m.jpg',
      subscriberCount: 1000,
      videoCount: 50,
    })
    expect(ch.uploads90d).toBe(1)
    expect(ch.uploads365d).toBe(2)
    expect(ch.lastUploadAt).toBe(NOW - 10 * 86400_000)
    // newest first, with views and durations
    expect(ch.recentUploads?.map((u) => u.title)).toEqual(['Upload 1', 'Upload 0'])
    expect(ch.recentUploads?.[0]).toMatchObject({
      publishedAt: NOW - 10 * 86400_000,
      thumbnailUrl: 'https://i.ytimg.com/vi/x1/mqdefault.jpg',
      viewCount: 12345,
      durationSec: 90,
    })
    expect(ch.statsAt).toBe(NOW)
    expect(o.cache.videos[vidId(0)].d).toBe(90)
    expect(o.cache.quota.units).toBe(3 + 120 + 5 + 3)
    // persisted
    const saved = await loadCache(cacheFile, NOW)
    expect(saved.quota.units).toBe(131)
  })

  it('re-fetches channels cached before handles, descriptions and newest uploads existed', async () => {
    const cache = emptyCache(NOW)
    // An entry written by the previous version: fresh, but no v / recentUploads / statsAt.
    cache.channels[chId(0)] = {
      found: true,
      fetchedAt: NOW,
      uploadsAt: NOW,
      lastUploadAt: NOW - 86400_000,
      uploads90d: 3,
      uploads365d: 9,
    }
    const p = pendingWork(cache, [chId(0)], [], NOW)
    expect(p).toMatchObject({
      channelsToList: [chId(0)],
      uploadsToFetch: [chId(0)],
      statsToFetch: [chId(0)],
      pendingChannels: 1,
    })
    const calls: Call[] = []
    await runEnrichment(
      base({ cache, channelIds: [chId(0)], videoIds: [], fetch: fakeFetch(okHandler, calls) }),
    )
    expect(calls.map((c) => c.endpoint)).toEqual(['channels', 'playlistItems', 'videos'])
    expect(cache.channels[chId(0)].recentUploads).toHaveLength(2)
    expect(pendingWork(cache, [chId(0)], [], NOW).pendingChannels).toBe(0)
  })

  it('stores the handle and description from channels.list', async () => {
    const cache = emptyCache(NOW)
    const handler = (c: Call) =>
      c.endpoint === 'channels'
        ? {
            body: {
              items: [
                {
                  id: chId(0),
                  snippet: { customUrl: 'somename', description: '  소개 글\n둘째 줄  ' },
                },
              ],
            },
          }
        : okHandler(c)
    await runEnrichment(
      base({ cache, channelIds: [chId(0)], videoIds: [], fetch: fakeFetch(handler) }),
    )
    expect(cache.channels[chId(0)]).toMatchObject({
      handle: '@somename',
      description: '소개 글\n둘째 줄',
    })
  })

  it('reuses the cache: nothing is fetched twice', async () => {
    const o = base()
    await runEnrichment({ ...o, fetch: fakeFetch(okHandler) })
    const calls: Call[] = []
    const r = await runEnrichment({
      ...o,
      cache: await loadCache(cacheFile, NOW),
      fetch: fakeFetch(okHandler, calls),
    })
    expect(calls).toHaveLength(0)
    expect(r.requests).toBe(0)
    const p = pendingWork(o.cache, o.channelIds, o.videoIds, NOW)
    expect(p.pendingChannels + p.pendingVideos).toBe(0)
    // channels go stale after 7 days
    const later = pendingWork(o.cache, o.channelIds, o.videoIds, NOW + 8 * 86400_000)
    expect(later.pendingChannels).toBe(120)
    expect(later.pendingVideos).toBe(0)
  })

  it('marks missing channels not found and missing playlists as no uploads', async () => {
    const o = base({ channelIds: [chId(1), chId(2)], videoIds: [vidId(1), vidId(2)] })
    const f = fakeFetch((c) => {
      if (c.endpoint === 'channels')
        return { body: { items: [{ id: chId(1), statistics: { hiddenSubscriberCount: true } }] } }
      if (c.endpoint === 'playlistItems') return apiError(404, 'playlistNotFound')
      return { body: { items: [{ id: vidId(1), contentDetails: { duration: 'P0D' } }] } }
    })
    const r = await runEnrichment({ ...o, fetch: f })
    expect(r.error).toBeUndefined()
    expect(o.cache.channels[chId(2)].found).toBe(false)
    expect(o.cache.channels[chId(1)].subscriberCount).toBeUndefined()
    expect(o.cache.channels[chId(1)]).toMatchObject({
      lastUploadAt: null,
      uploads90d: 0,
      uploads365d: 0,
    })
    expect(o.cache.channels[chId(2)].lastUploadAt).toBeUndefined()
    expect(o.cache.videos[vidId(1)].d).toBe(0)
    expect(o.cache.videos[vidId(2)].d).toBeNull()
  })

  it('stops at the daily budget and keeps pending counts', async () => {
    const o = base({ dailyQuota: 10, concurrency: 1 })
    const calls: Call[] = []
    const r = await runEnrichment({ ...o, fetch: fakeFetch(okHandler, calls) })
    expect(r.error).toBe(MSG_QUOTA)
    expect(calls).toHaveLength(10)
    const p = pendingWork(o.cache, o.channelIds, o.videoIds, NOW)
    expect(p.pendingVideos).toBe(130)
    expect(p.pendingChannels).toBeGreaterThan(0)
    // a second run the same day makes no requests
    const again: Call[] = []
    const r2 = await runEnrichment({ ...o, fetch: fakeFetch(okHandler, again) })
    expect(r2.error).toBe(MSG_QUOTA)
    expect(again).toHaveLength(0)
    // next Pacific day it resumes
    const next = await runEnrichment({
      ...o,
      now: () => NOW + 86400_000,
      dailyQuota: 9000,
      fetch: fakeFetch(okHandler),
    })
    expect(next.error).toBeUndefined()
  })

  it('stops on quotaExceeded from the API', async () => {
    const o = base()
    const calls: Call[] = []
    const r = await runEnrichment({
      ...o,
      concurrency: 1,
      fetch: fakeFetch(
        (c) => (c.endpoint === 'videos' ? apiError(403, 'quotaExceeded') : okHandler(c)),
        calls,
      ),
    })
    expect(r.error).toBe(MSG_QUOTA)
    expect(calls.filter((c) => c.endpoint === 'videos')).toHaveLength(1)
    expect(unitsToday(o.cache, NOW)).toBeGreaterThanOrEqual(9000)
    expect(pendingWork(o.cache, o.channelIds, o.videoIds, NOW).pendingVideos).toBe(130)
  })

  it('stops once on an invalid key', async () => {
    const o = base()
    const calls: Call[] = []
    const r = await runEnrichment({
      ...o,
      fetch: fakeFetch(
        () => apiError(400, 'badRequest', 'API key not valid. Please pass a valid API key.'),
        calls,
      ),
    })
    expect(r.error).toBe(MSG_KEY)
    expect(calls.length).toBeLessThanOrEqual(4)
    expect(Object.keys(o.cache.channels)).toHaveLength(0)
  })

  it('stops gracefully on network errors', async () => {
    const o = base()
    const r = await runEnrichment({ ...o, fetch: fakeFetch(() => 'network') })
    expect(r.error).toMatch(/네트워크/)
  })

  it('writes the cache atomically as JSON', async () => {
    const o = base({ channelIds: [chId(1)], videoIds: [] })
    await runEnrichment({ ...o, fetch: fakeFetch(okHandler) })
    const parsed = JSON.parse(await readFile(cacheFile, 'utf8')) as YtCache
    expect(parsed.version).toBe(1)
    expect(parsed.channels[chId(1)].found).toBe(true)
  })
})
