import { describe, expect, it, vi } from 'vitest'
import type { ChannelEnrichment } from '../src/lib/analysis'
import {
  cloudUnreachable,
  getCloudConfig,
  planLookups,
  realSleep,
  runLookups,
} from '../src/lib/cloud'
import type { WatchEvent } from '../src/lib/types'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

const ch = (n: number) => `UC${String(n).padStart(22, 'a')}`
const vid = (n: number) => `v${String(n).padStart(10, '0')}`
const ev = (v: string | null, c: string, t: number): WatchEvent => ({
  videoId: v,
  channelId: c,
  watchedAt: t,
  isShorts: false,
  title: 't',
})

describe('getCloudConfig', () => {
  it('null for HTML and for other versions', async () => {
    const html = (async () =>
      new Response('<!doctype html>', {
        headers: { 'content-type': 'text/html' },
      })) as unknown as typeof fetch
    expect(await getCloudConfig(html)).toBeNull()
    expect(await getCloudConfig((async () => json({ version: 2 })) as typeof fetch)).toBeNull()
  })
  it('parses and sanitizes ads', async () => {
    const c = await getCloudConfig((async () =>
      json({
        version: 1,
        enrichment: true,
        bulkUnsubscribe: true,
        ads: {
          enabled: true,
          provider: 'adfit',
          client: '',
          frameOrigin: 'https://ads.example.com',
          slots: { summary: { unit: 'u1', width: 320, height: 100 }, bogus: { unit: 'x' } },
        },
      })) as typeof fetch)
    expect(c?.enrichment).toBe(true)
    expect(c?.bulkUnsubscribe).toBe(true)
    expect(c?.oauthTesting).toBeUndefined()
    expect(c?.ads.enabled).toBe(true)
    expect(Object.keys(c!.ads.slots)).toEqual(['summary'])
  })
  it('turns ads off without an https frame origin', async () => {
    const c = await getCloudConfig((async () =>
      json({
        version: 1,
        ads: { enabled: true, provider: 'adsense', frameOrigin: 'http://x' },
      })) as typeof fetch)
    expect(c?.ads.enabled).toBe(false)
  })
})

describe('cloudUnreachable', () => {
  const html = (async () =>
    new Response('<!doctype html>', {
      headers: { 'content-type': 'text/html' },
    })) as unknown as typeof fetch
  const down = (async () => {
    throw new TypeError('fetch failed')
  }) as unknown as typeof fetch
  const origin = 'https://app.example.com'

  it('a public build without a server says so (Pages SPA fallback, outage)', async () => {
    expect(cloudUnreachable(await getCloudConfig(html), origin)).toBe(true)
    expect(cloudUnreachable(await getCloudConfig(down), origin)).toBe(true)
  })
  it('other builds run without a server quietly', async () => {
    expect(cloudUnreachable(await getCloudConfig(html), '')).toBe(false)
  })
  it('a server that answers is fine', async () => {
    const ok = (async () => json({ version: 1 })) as typeof fetch
    expect(cloudUnreachable(await getCloudConfig(ok), origin)).toBe(false)
  })
})

describe('planLookups', () => {
  it('orders videos: subscribed first, newest first; skips known and complete', () => {
    const done: ChannelEnrichment = { found: true, fetchedAt: 1000, recentUploads: [] }
    const events = [
      ev(vid(1), ch(1), 10),
      ev(vid(2), ch(9), 30), // not subscribed
      ev(vid(3), ch(2), 20),
      ev(vid(3), ch(2), 25), // repeat
      ev(vid(4), ch(1), 5), // known
      ev(null, ch(1), 50),
    ]
    const p = planLookups(
      [ch(1), ch(2), ch(3)],
      events,
      {
        channels: { [ch(3)]: done, [ch(2)]: { found: true, fetchedAt: 1 } },
        durations: { [vid(4)]: 60 },
      },
      2000,
    )
    expect(p.channels).toEqual([ch(1), ch(2)])
    expect(p.videos).toEqual([vid(3), vid(1), vid(2)])
    const old = planLookups(
      [ch(1)],
      [ev(vid(5), ch(1), 400 * 86_400_000), ev(vid(6), ch(9), 1), ev(vid(7), ch(1), 1)],
      { channels: {}, durations: {} },
    )
    expect(old.videos).toEqual([vid(5), vid(7)])
    const later = planLookups(
      [ch(3)],
      [],
      { channels: { [ch(3)]: done }, durations: {} },
      31 * 86_400_000,
    )
    expect(later.channels).toEqual([ch(3)])
  })
})

describe('runLookups', () => {
  it('stops at a quota answer and reports pending', async () => {
    const calls: string[] = []
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push(url)
      const ids = (JSON.parse(String(init.body)) as { ids: string[] }).ids
      if (url.endsWith('channels')) {
        return json({
          version: 1,
          channels: Object.fromEntries(
            ids.map((id) => [id, { found: true, fetchedAt: 1, recentUploads: [] }]),
          ),
          pending: [],
        })
      }
      return json({
        version: 1,
        durations: { [ids[0]]: 100 },
        pending: ids.slice(1),
        error: 'quota',
      })
    }) as unknown as typeof fetch
    const videos = Array.from({ length: 450 }, (_, i) => vid(i))
    const r = await runLookups({ channels: [ch(1), ch(2)], videos }, { fetchFn })
    expect(r.pendingChannels).toBe(0)
    expect(Object.keys(r.durations)).toHaveLength(1)
    expect(r.pendingVideos).toBe(449)
    expect(r.error).toBe('quota')
    expect(calls).toEqual(['api/v1/channels', 'api/v1/videos'])
  })
  it('maps 429 to rate_limited', async () => {
    const fetchFn = (async () => json({ error: 'rate_limited' }, 429)) as unknown as typeof fetch
    const waits: number[] = []
    const r = await runLookups(
      { channels: [ch(1)], videos: [] },
      { fetchFn, sleep: async (ms) => void waits.push(ms) },
    )
    expect(waits).toHaveLength(4)
    expect(r.error).toBe('rate_limited')
    expect(r.pendingChannels).toBe(1)
  })
})

describe('rate limit retry', () => {
  it('waits out a short 429 and continues', async () => {
    let n = 0
    const fetchFn = (async (_u: string, init: RequestInit) => {
      if (n++ === 0) return new Response('{}', { status: 429, headers: { 'retry-after': '3' } })
      const ids = (JSON.parse(String(init.body)) as { ids: string[] }).ids
      return json({ version: 1, durations: { [ids[0]]: 5 }, pending: [] })
    }) as unknown as typeof fetch
    const waits: number[] = []
    const r = await runLookups(
      { channels: [], videos: [vid(1)] },
      { fetchFn, sleep: async (ms) => void waits.push(ms) },
    )
    expect(waits).toEqual([3000])
    expect(r.error).toBeUndefined()
    expect(r.durations[vid(1)]).toBe(5)
  })
})

describe('realSleep', () => {
  it('returns immediately without attaching a listener when the signal is already aborted', async () => {
    const ctl = new AbortController()
    ctl.abort()
    const add = vi.spyOn(ctl.signal, 'addEventListener')
    await realSleep(60_000, ctl.signal)
    expect(add).not.toHaveBeenCalled()
  })

  it('removes its abort listener when the timer finishes normally', async () => {
    const ctl = new AbortController()
    const add = vi.spyOn(ctl.signal, 'addEventListener')
    const remove = vi.spyOn(ctl.signal, 'removeEventListener')
    await realSleep(5, ctl.signal)
    expect(add).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledWith('abort', add.mock.calls[0][1])
  })

  it('resolves promptly when aborted mid-sleep', async () => {
    const ctl = new AbortController()
    const p = realSleep(60_000, ctl.signal)
    ctl.abort()
    await p
  })
})

describe('API on its own host', () => {
  it('relative paths and plain options without an API origin', async () => {
    const { cloudInit, cloudUrl } = await import('../src/lib/cloud-url')
    expect(cloudUrl('api/v1/config', '')).toBe('api/v1/config')
    const init = { method: 'POST' }
    expect(cloudInit(init, '')).toBe(init)
  })

  it('absolute URLs and CORS with the cookie with one', async () => {
    const { cloudInit, cloudUrl } = await import('../src/lib/cloud-url')
    const api = 'https://api.app.example.com'
    expect(cloudUrl('api/v1/channels', api)).toBe('https://api.app.example.com/api/v1/channels')
    expect(cloudInit({ method: 'POST', cache: 'no-store' }, api)).toEqual({
      method: 'POST',
      cache: 'no-store',
      mode: 'cors',
      credentials: 'include',
    })
  })

  it('every request to the server goes through cloudUrl', async () => {
    const { readFileSync } = await import('node:fs')
    for (const f of ['cloud.ts', 'auth.ts', 'youtube-oauth.ts']) {
      const src = readFileSync(new URL(`../src/lib/${f}`, import.meta.url), 'utf8')
      expect(src.match(/fetchFn\(/g)?.length, f).toBeGreaterThan(0)
      expect(src.match(/fetchFn\((?!\s*cloudUrl\()/g), f).toBeNull()
      expect(src.match(/cloudUrl\([^)]*\),(?!\s*cloudInit\()/g), f).toBeNull()
    }
    const auth = readFileSync(new URL('../src/lib/auth.ts', import.meta.url), 'utf8')
    expect(auth).toContain('go(cloudUrl(CLOUD_PATHS.signIn))')
  })
})
