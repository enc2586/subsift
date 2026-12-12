import { describe, expect, it, vi } from 'vitest'
import { ensureInfo, idsToFetch, isStale } from '../src/lib/channel-info'
import type { ChannelInfo } from '../src/lib/db'
import { YouTubeApiError, fetchChannels, validateApiKey } from '../src/lib/youtube'

const ids = (n: number) => Array.from({ length: n }, (_, i) => `UC${String(i).padStart(4, '0')}`)

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status })
}

/** Mock API: every id except those in `missing` exists. */
function mockFetch(opts: { missing?: Set<string>; hidden?: Set<string> } = {}) {
  const calls: URL[] = []
  const fn = vi.fn((input: RequestInfo | URL) => {
    const url = new URL(String(input))
    calls.push(url)
    const list = (url.searchParams.get('id') ?? '').split(',')
    const items = list
      .filter((id) => !opts.missing?.has(id))
      .map((id) => ({
        id,
        snippet: {
          thumbnails: {
            default: { url: `https://yt3.ggpht.com/${id}-d` },
            medium: { url: `https://yt3.ggpht.com/${id}-m` },
          },
        },
        statistics: opts.hidden?.has(id)
          ? { hiddenSubscriberCount: true }
          : { subscriberCount: '1234' },
      }))
    return Promise.resolve(json({ items }))
  })
  return { fn: fn as unknown as typeof fetch, calls }
}

const apiError = (status: number, reason: string, message = 'm') =>
  json({ error: { code: status, message, errors: [{ reason }] } }, status)

describe('fetchChannels', () => {
  it('sends one request per 50 ids with key and nothing else', async () => {
    const { fn, calls } = mockFetch()
    const out = await fetchChannels(ids(120), 'test-key', fn)
    expect(out).toHaveLength(120)
    expect(calls).toHaveLength(3)
    expect(calls.map((u) => u.searchParams.get('id')!.split(',').length)).toEqual([50, 50, 20])
    for (const u of calls) {
      expect(u.origin + u.pathname).toBe('https://www.googleapis.com/youtube/v3/channels')
      expect(u.searchParams.get('key')).toBe('test-key')
      expect(u.searchParams.get('part')).toBe('snippet,statistics')
      expect([...u.searchParams.keys()].sort()).toEqual(['id', 'key', 'maxResults', 'part'])
    }
  })

  it('makes no request for an empty list', async () => {
    const { fn, calls } = mockFetch()
    expect(await fetchChannels([], 'test-key', fn)).toEqual([])
    expect(calls).toHaveLength(0)
  })

  it('maps thumbnails, hidden counts and missing ids', async () => {
    const [a, b, c] = ids(3)
    const { fn } = mockFetch({ missing: new Set([c]), hidden: new Set([b]) })
    const out = await fetchChannels([a, b, c], 'test-key', fn)
    expect(out[0]).toMatchObject({
      channelId: a,
      thumbnailUrl: `https://yt3.ggpht.com/${a}-m`,
      subscriberCount: 1234,
      found: true,
    })
    expect(out[1]).toMatchObject({ channelId: b, found: true, subscriberCount: undefined })
    expect(out[2]).toMatchObject({ channelId: c, found: false })
    expect(out[2].thumbnailUrl).toBeUndefined()
  })

  it('falls back to the default thumbnail', async () => {
    const fn = (() =>
      Promise.resolve(
        json({ items: [{ id: 'x', snippet: { thumbnails: { default: { url: 'https://d' } } } }] }),
      )) as unknown as typeof fetch
    const [info] = await fetchChannels(['x'], 'test-key', fn)
    expect(info.thumbnailUrl).toBe('https://d')
    expect(info.subscriberCount).toBeUndefined()
  })

  it('parses API errors', async () => {
    const f = (r: Response) => (() => Promise.resolve(r)) as unknown as typeof fetch
    const e1 = await fetchChannels(['x'], 'k', f(apiError(400, 'keyInvalid', 'bad'))).catch(
      (e) => e,
    )
    expect(e1).toBeInstanceOf(YouTubeApiError)
    expect(e1).toMatchObject({ status: 400, reason: 'keyInvalid', message: 'bad' })
    const e2 = await fetchChannels(['x'], 'k', f(apiError(403, 'quotaExceeded'))).catch((e) => e)
    expect(e2).toMatchObject({ status: 403, reason: 'quotaExceeded' })
  })
})

describe('validateApiKey', () => {
  it('is ok for a working key', async () => {
    const { fn, calls } = mockFetch()
    expect(await validateApiKey('test-key', fn)).toEqual({ ok: true })
    expect(calls).toHaveLength(1)
    expect(calls[0].searchParams.get('part')).toBe('id')
  })

  it('returns Korean messages by reason', async () => {
    const f = (r: Response) => (() => Promise.resolve(r)) as unknown as typeof fetch
    const bad = await validateApiKey('k', f(apiError(400, 'keyInvalid')))
    expect(bad).toMatchObject({ ok: false, error: expect.stringContaining('API 키') })
    const quota = await validateApiKey('k', f(apiError(403, 'quotaExceeded')))
    expect(quota).toMatchObject({ ok: false, error: expect.stringContaining('할당량') })
    const off = await validateApiKey('k', f(apiError(403, 'accessNotConfigured')))
    expect(off).toMatchObject({ ok: false, error: expect.stringContaining('사용 설정') })
  })
})

describe('cache rules', () => {
  const DAY = 86_400_000
  const now = 1_000 * DAY
  const info = (found: boolean, ageDays: number): ChannelInfo => ({
    channelId: 'a',
    found,
    fetchedAt: now - ageDays * DAY,
  })

  it('staleness: 30 days for found, 7 days for missing', () => {
    expect(isStale(undefined, now)).toBe(true)
    expect(isStale(info(true, 29), now)).toBe(false)
    expect(isStale(info(true, 31), now)).toBe(true)
    expect(isStale(info(false, 6), now)).toBe(false)
    expect(isStale(info(false, 8), now)).toBe(true)
  })

  it('idsToFetch keeps priority order, dedupes and skips fresh entries', () => {
    const cache = new Map([['b', { ...info(true, 1), channelId: 'b' }]])
    expect(idsToFetch(['c', 'b', 'a', 'c'], cache, now)).toEqual(['c', 'a'])
  })

  it('ensureInfo fetches in 50s and reports each batch', async () => {
    const { fn, calls } = mockFetch()
    const seen: number[] = []
    const r = await ensureInfo(ids(120), new Map(), 'test-key', {
      fetchFn: fn,
      onBatch: (infos) => void seen.push(infos.length),
    })
    expect(calls).toHaveLength(3)
    expect(seen).toEqual([50, 50, 20])
    expect(r).toEqual({ fetched: 120, requests: 3 })
  })

  it('ensureInfo never runs without a key', async () => {
    const { fn, calls } = mockFetch()
    await ensureInfo(ids(5), new Map(), '', { fetchFn: fn, onBatch: () => {} })
    expect(calls).toHaveLength(0)
  })

  it('ensureInfo stops on quotaExceeded and keeps earlier batches', async () => {
    let n = 0
    const fn = (() =>
      Promise.resolve(
        ++n === 1 ? json({ items: [] }) : apiError(403, 'quotaExceeded'),
      )) as unknown as typeof fetch
    const seen: ChannelInfo[][] = []
    const r = await ensureInfo(ids(150), new Map(), 'test-key', {
      fetchFn: fn,
      onBatch: (i) => void seen.push(i),
    })
    expect(n).toBe(2)
    expect(seen).toHaveLength(1)
    expect(r.error).toContain('할당량')
  })

  it('ensureInfo stops on keyInvalid', async () => {
    const fn = vi.fn(() => Promise.resolve(apiError(400, 'keyInvalid'))) as unknown as typeof fetch
    const r = await ensureInfo(ids(150), new Map(), 'bad', { fetchFn: fn, onBatch: () => {} })
    expect(fn).toHaveBeenCalledTimes(1)
    expect(r.error).toContain('API 키')
  })
})
