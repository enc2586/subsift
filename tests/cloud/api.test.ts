import { describe, expect, it } from 'vitest'
import { MAX_AGE_MS } from '../../cloud/lookup.ts'
import { normalizeIp } from '../../cloud/limits.ts'
import {
  CHANNEL_TTL_MS,
  NULL_VIDEO_TTL_MS,
  pacificDay,
  toEnrichment,
} from '../../cloud/channel-cache.ts'
import type { ChannelsResponse, CloudConfig, VideosResponse } from '../../src/lib/cloud-api.ts'
import { channelId, channelIds, NOW, post, setup, videoId, videoIds } from './helpers.ts'
import type { Setup } from './helpers.ts'

const DAY = 86400_000

async function channels(s: Setup, ids: string[]) {
  return (await (await post(s, 'channels', { ids })).json()) as ChannelsResponse
}
async function videos(s: Setup, ids: string[]) {
  return (await (await post(s, 'videos', { ids })).json()) as VideosResponse
}
const spent = (s: Setup) => s.store.units(pacificDay(s.clock.now))

describe('config and health', () => {
  it('reports what the server offers, without the key', async () => {
    const s = setup({
      OAUTH_CLIENT_ID: 'test-client.apps.googleusercontent.com',
      OAUTH_CLIENT_SECRET: 'test-secret',
    })
    const res = await s.app.request('/api/v1/config')
    const raw = await res.text()
    expect(raw).not.toContain('test-key')
    expect(raw).not.toContain('test-client')
    expect(raw).not.toContain('test-secret')
    expect(JSON.parse(raw) as CloudConfig).toEqual({
      version: 1,
      enrichment: true,
      bulkUnsubscribe: true,
      ads: {
        enabled: false,
        provider: 'none',
        client: '',
        frameOrigin: '',
        slots: {},
      },
    })
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await (await s.app.request('/api/v1/health')).json()).toEqual({ ok: true })
  })

  it('answers unknown api paths with a JSON 404', async () => {
    const s = setup()
    for (const [method, url] of [
      ['GET', '/api/v1/nope'],
      ['GET', '/api/v1/channels'],
      ['POST', '/api'],
    ]) {
      const res = await s.app.request(url, { method })
      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'not_found' })
    }
  })
})

describe('validation', () => {
  it('rejects bodies that are not an id list', async () => {
    const s = setup()
    for (const body of ['', 'x', '{}', '{"ids":"a"}', '{"ids":[1]}', 'null']) {
      expect((await post(s, 'channels', body)).status).toBe(400)
    }
    expect(s.api.calls).toEqual([])
  })

  it('rejects too many ids and too large bodies', async () => {
    const s = setup()
    expect((await post(s, 'channels', { ids: channelIds(51) })).status).toBe(400)
    expect((await post(s, 'videos', { ids: videoIds(201) })).status).toBe(400)
    expect((await post(s, 'videos', { ids: ['x'.repeat(20_000)] })).status).toBe(413)
    expect(s.api.calls).toEqual([])
    expect((await post(s, 'videos', { ids: videoIds(200) })).status).toBe(200)
  })

  it('drops malformed ids and duplicates', async () => {
    const s = setup()
    const body = await channels(s, [channelId(1), channelId(1), 'UCshort', '../etc', videoId(1)])
    expect(Object.keys(body.channels)).toEqual([channelId(1)])
    expect(body.pending).toEqual([])
    const v = await videos(s, ['bad', videoId(2), videoId(2), 'a&key=b,c'])
    expect(v.durations).toEqual({ [videoId(2)]: 65 })
    expect(v.pending).toEqual([])
  })

  it('spends nothing when no id is valid', async () => {
    const s = setup()
    expect(await videos(s, ['nope'])).toEqual({ version: 1, durations: {}, pending: [] })
    expect(spent(s)).toBe(0)
  })
})

describe('channels', () => {
  it('fetches details, uploads and their stats, then answers from the cache', async () => {
    const s = setup()
    s.api.missing.add(channelId(3))
    const body = await channels(s, channelIds(4))
    expect(body.pending).toEqual([])
    expect(body.error).toBeUndefined()
    expect(body.channels[channelId(3)]).toEqual({ found: false, fetchedAt: NOW })
    const c = body.channels[channelId(0)]
    expect(c).toMatchObject({
      found: true,
      handle: '@handle',
      subscriberCount: 12,
      videoCount: 3,
      lastUploadAt: NOW - DAY,
      fetchedAt: NOW,
    })
    // No counts derived from API data (docs/POLICY.md).
    expect(c).not.toHaveProperty('uploads90d')
    expect(c).not.toHaveProperty('uploads365d')
    expect(c.recentUploads?.[0]).toMatchObject({ durationSec: 65, viewCount: 7 })
    expect(c).not.toHaveProperty('uploadsAt')
    expect(c).not.toHaveProperty('v')
    // 1 channels.list, 3 playlists, 1 videos.list
    expect(spent(s)).toBe(5)

    s.clock.now += CHANNEL_TTL_MS - 1
    expect((await channels(s, channelIds(4))).channels).toEqual(body.channels)
    expect(s.api.calls).toHaveLength(5)

    s.clock.now += 1
    await channels(s, channelIds(4))
    expect(s.api.calls).toHaveLength(10)
  })

  it('shares one lookup between requests that arrive together', async () => {
    const s = setup()
    let open = () => {}
    s.api.gate = new Promise<void>((r) => (open = r))
    const both = Promise.all([channels(s, channelIds(2)), channels(s, channelIds(2))])
    await new Promise((r) => setTimeout(r, 20))
    open()
    const [a, b] = await both
    expect(a).toEqual(b)
    expect(a.pending).toEqual([])
    expect(spent(s)).toBe(4)
  })

  it('keeps partial data and lists the id as pending', async () => {
    const s = setup()
    s.api.fail = { endpoint: 'playlistItems', status: 500, reason: 'backendError' }
    const body = await channels(s, channelIds(5))
    expect(body.pending).toEqual(channelIds(5))
    expect(body.error).toBe('unavailable')
    expect(body.channels[channelId(0)]).toMatchObject({ found: true, subscriberCount: 12 })
    expect(body.channels[channelId(0)]).not.toHaveProperty('recentUploads')
  })

  it('serves stale data while it cannot refresh, but never past 30 days', async () => {
    const s = setup()
    await channels(s, [channelId(1)])
    s.api.fail = { endpoint: '*', status: 500, reason: 'backendError' }
    s.clock.now += CHANNEL_TTL_MS
    const stale = await channels(s, [channelId(1)])
    expect(stale.pending).toEqual([channelId(1)])
    expect(stale.channels[channelId(1)].recentUploads).toHaveLength(2)
    s.clock.now = NOW + MAX_AGE_MS
    expect((await channels(s, [channelId(1)])).channels).toEqual({})
  })
})

describe('cache entries from before upload counts were dropped', () => {
  it('drop uploads90d/365d on the way out (docs/POLICY.md)', () => {
    const legacy = {
      found: true,
      lastUploadAt: NOW - DAY,
      fetchedAt: NOW - 2 * DAY,
      uploadsAt: NOW - DAY,
      v: 2,
      ...{ uploads90d: 3, uploads365d: 12 },
    }
    expect(toEnrichment(legacy)).toEqual({
      found: true,
      lastUploadAt: NOW - DAY,
      fetchedAt: NOW - DAY,
    })
  })
})

describe('videos', () => {
  it('batches by 50 and remembers missing videos for 30 days', async () => {
    const s = setup()
    s.api.missing.add(videoId(7))
    const body = await videos(s, videoIds(120))
    expect(Object.keys(body.durations)).toHaveLength(120)
    expect(body.durations[videoId(7)]).toBeNull()
    expect(spent(s)).toBe(3)
    s.clock.now += NULL_VIDEO_TTL_MS - 1
    await videos(s, videoIds(120))
    expect(spent(s)).toBe(0) // another quota day, nothing fetched
    s.clock.now += 1
    await videos(s, [videoId(7)])
    expect(spent(s)).toBe(1)
  })

  it('purges data older than 30 days', async () => {
    const s = setup()
    await videos(s, [videoId(1)])
    s.store.purge(NOW, pacificDay(NOW))
    expect(s.store.getVideo(videoId(1))).toBeDefined()
    s.store.purge(NOW + 1, '9999-01-01')
    expect(s.store.getVideo(videoId(1))).toBeUndefined()
    expect(spent(s)).toBe(0)
  })
})

describe('budgets', () => {
  it('limits what one client spends per day; cache hits are free', async () => {
    const s = setup({ CLIENT_DAILY_UNITS: '2' })
    const first = await videos(s, videoIds(150))
    expect(first.error).toBe('rate_limited')
    expect(Object.keys(first.durations)).toHaveLength(100)
    expect(first.pending).toEqual(videoIds(50, 100))
    expect((await videos(s, videoIds(100))).error).toBeUndefined()

    s.peer.address = '203.0.113.2'
    expect((await videos(s, videoIds(150))).pending).toEqual([])
    expect(spent(s)).toBe(3)

    s.peer.address = '203.0.113.1'
    s.clock.now += DAY
    expect((await videos(s, videoIds(50, 500))).pending).toEqual([])
  })

  it('stops everyone at the global quota and starts again the next Pacific day', async () => {
    const s = setup({ DAILY_QUOTA: '2' })
    await videos(s, videoIds(100))
    s.peer.address = '203.0.113.2'
    const body = await videos(s, videoIds(100, 1000))
    expect(body).toMatchObject({ error: 'quota', durations: {} })
    expect(body.pending).toHaveLength(100)
    expect((await videos(s, videoIds(100))).error).toBeUndefined()
    expect(s.api.calls).toHaveLength(2)
    s.clock.now += DAY
    expect((await videos(s, videoIds(100, 1000))).pending).toEqual([])
  })

  it('lookups stop once unsubscribe spending used the project quota', async () => {
    const s = setup({ PROJECT_QUOTA: '100', DAILY_QUOTA: '90' })
    s.store.addUnsubUnits(pacificDay(s.clock.now), 100)
    const before = s.api.calls.length
    expect((await channels(s, [channelId(1)])).error).toBe('quota')
    expect(s.api.calls.length).toBe(before)
  })

  it('lookups and unsubscribe together stay within the project quota', async () => {
    const s = setup({ PROJECT_QUOTA: '100', DAILY_QUOTA: '90' })
    s.store.addUnsubUnits(pacificDay(s.clock.now), 99)
    // 100 videos are two calls; only the first fits.
    const body = await videos(s, videoIds(100))
    expect(body.error).toBe('quota')
    expect(s.api.calls).toEqual(['videos'])
    expect(spent(s) + s.store.unsubUnits(pacificDay(s.clock.now)).units).toBe(100)
  })

  it('lookups stop once bulk unsubscribe heard quotaExceeded', async () => {
    const s = setup()
    s.store.markOut(pacificDay(s.clock.now))
    expect((await channels(s, [channelId(1)])).error).toBe('quota')
    expect(s.api.calls).toEqual([])
  })

  it('treats a YouTube quota error as the day being used up', async () => {
    const s = setup()
    s.api.fail = { endpoint: '*', status: 403, reason: 'quotaExceeded' }
    expect((await videos(s, videoIds(100))).error).toBe('quota')
    expect(spent(s)).toBe(7000) // the default DAILY_QUOTA
    s.api.fail = undefined
    expect((await channels(s, [channelId(1)])).error).toBe('quota')
    expect(s.api.calls).toEqual(['videos'])
  })

  it('reports a bad key as unavailable and stops after one call', async () => {
    const s = setup()
    s.api.fail = { endpoint: '*', status: 400, reason: 'keyInvalid' }
    expect((await videos(s, videoIds(100))).error).toBe('unavailable')
    expect(s.api.calls).toHaveLength(1)
    expect(s.logs.join('\n')).toContain('youtube error: key')
  })

  it('answers everything as pending without an API key', async () => {
    const s = setup({ YT_API_KEY: '' })
    expect(((await (await s.app.request('/api/v1/config')).json()) as CloudConfig).enrichment).toBe(
      false,
    )
    expect(await channels(s, [channelId(1)])).toEqual({
      version: 1,
      channels: {},
      pending: [channelId(1)],
      error: 'unavailable',
    })
    expect(s.api.calls).toEqual([])
  })

  it('answers 429 when a client asks too often', async () => {
    const s = setup({ RATE_PER_MINUTE: '3' })
    for (let i = 0; i < 3; i++) expect((await post(s, 'videos', { ids: [] })).status).toBe(200)
    const res = await post(s, 'videos', { ids: [videoId(1)] })
    expect(res.status).toBe(429)
    expect(res.headers.get('retry-after')).toBe('20')
    expect(await res.json()).toEqual({
      version: 1,
      durations: {},
      pending: [videoId(1)],
      error: 'rate_limited',
    })
    s.peer.address = '203.0.113.2'
    expect((await post(s, 'videos', { ids: [] })).status).toBe(200)
    s.peer.address = '203.0.113.1'
    s.clock.now += 20_000
    expect((await post(s, 'videos', { ids: [] })).status).toBe(200)
  })
})

describe('client address', () => {
  async function remaining(env: Record<string, string>, headers: Record<string, string>[]) {
    const s = setup({ RATE_PER_MINUTE: '1', ...env })
    const out: number[] = []
    for (const h of headers) out.push((await post(s, 'videos', { ids: [] }, h)).status)
    return out
  }
  const two = [{ 'x-forwarded-for': '198.51.100.1' }, { 'x-forwarded-for': '198.51.100.2' }]

  it('ignores proxy headers unless the proxy is trusted', async () => {
    expect(await remaining({}, two)).toEqual([200, 429])
    expect(await remaining({ TRUST_PROXY: '1' }, two)).toEqual([200, 200])
  })

  it('uses the entry our proxy appended, not what the client sent', async () => {
    const spoofed: Record<string, string>[] = [
      { 'x-forwarded-for': 'a, 198.51.100.1' },
      { 'x-forwarded-for': 'b, 198.51.100.1', 'fly-client-ip': '198.51.100.9' },
    ]
    expect(await remaining({ TRUST_PROXY: '1' }, spoofed)).toEqual([200, 429])
    expect(await remaining({ TRUST_PROXY: '1', FLY_APP_NAME: 'x' }, spoofed)).toEqual([200, 200])
  })

  it('TRUST_PROXY=cloudflare reads CF-Connecting-IP and nothing else', async () => {
    const cf = [{ 'cf-connecting-ip': '198.51.100.1' }, { 'cf-connecting-ip': '198.51.100.2' }]
    expect(await remaining({ TRUST_PROXY: 'cloudflare' }, cf)).toEqual([200, 200])
    // Same visitor, whatever else the client put in the request.
    const same = [
      { 'cf-connecting-ip': '198.51.100.1', 'x-forwarded-for': '198.51.100.7' },
      { 'cf-connecting-ip': '198.51.100.1', 'x-forwarded-for': '198.51.100.8' },
    ]
    expect(await remaining({ TRUST_PROXY: 'cloudflare' }, same)).toEqual([200, 429])
    // X-Forwarded-For and Fly-Client-IP mean nothing in this mode; without the header it is the peer.
    expect(await remaining({ TRUST_PROXY: 'cloudflare' }, two)).toEqual([200, 429])
    expect(
      await remaining({ TRUST_PROXY: 'cloudflare', FLY_APP_NAME: 'x' }, [
        { 'fly-client-ip': '198.51.100.1' },
        { 'fly-client-ip': '198.51.100.2' },
      ]),
    ).toEqual([200, 429])
    // The default and TRUST_PROXY=1 ignore CF-Connecting-IP.
    expect(await remaining({}, cf)).toEqual([200, 429])
    expect(await remaining({ TRUST_PROXY: '1' }, cf)).toEqual([200, 429])
  })

  it('reads TRUST_PROXY as 0, 1 or cloudflare', async () => {
    const { loadConfig } = await import('../../cloud/config.ts')
    const t = (v: string) => loadConfig({ TRUST_PROXY: v })
    expect(t('').config.app.trustProxy).toBe('off')
    expect(t('0').config.app.trustProxy).toBe('off')
    expect(t('1').config.app.trustProxy).toBe('forwarded')
    expect(t('true').config.app.trustProxy).toBe('forwarded')
    expect(t('Cloudflare').config.app.trustProxy).toBe('cloudflare')
    const odd = t('yes')
    expect(odd.config.app.trustProxy).toBe('off')
    expect(odd.warnings.join()).toMatch(/TRUST_PROXY/)
  })

  it('counts an IPv6 /64 as one client', () => {
    expect(normalizeIp('2001:db8:0:1::5')).toBe(normalizeIp('2001:0DB8:0000:0001:ffff:1:2:3'))
    expect(normalizeIp('2001:db8:0:2::5')).not.toBe(normalizeIp('2001:db8:0:1::5'))
    expect(normalizeIp('::ffff:192.0.2.1')).toBe('192.0.2.1')
  })
})

describe('origin check', () => {
  it('accepts the same origin (scheme and host) or PUBLIC_ORIGIN and rejects downgrades and other sites', async () => {
    const s = setup({ PUBLIC_ORIGIN: 'https://subsift.example.com' })
    const status = async (origin: string, host = 'localhost:8787') =>
      (await post(s, 'videos', { ids: [] }, { origin, host })).status
    expect(await status('https://subsift.example.com')).toBe(200)
    expect(await status('http://subsift.example.com', 'subsift.example.com')).toBe(403)
    expect(await status('http://localhost:8787')).toBe(200)
    expect(await status('ftp://localhost:8787')).toBe(403)
    expect(await status('https://app.example.org', 'app.example.org:443')).toBe(200)
    expect(await status('http://app.example.org', 'app.example.org:443')).toBe(403)
    expect(await status('https://evil.example')).toBe(403)
    expect(await status('null')).toBe(403)
    expect((await post(s, 'videos', { ids: [] })).status).toBe(200)

    // Without PUBLIC_ORIGIN (e.g. Tailscale): non-loopback hosts require https.
    const ts = setup({ PUBLIC_ORIGIN: '' })
    const tsStatus = async (origin: string, host: string) =>
      (await post(ts, 'videos', { ids: [] }, { origin, host })).status
    expect(await tsStatus('https://box.tailnet.ts.net:8443', 'box.tailnet.ts.net:8443')).toBe(200)
    expect(await tsStatus('http://box.tailnet.ts.net:8443', 'box.tailnet.ts.net:8443')).toBe(403)
    expect(await tsStatus('http://127.0.0.1:4180', '127.0.0.1:4180')).toBe(200)

    // With HSTS enabled, plain http is rejected even on loopback.
    const hsts = setup({ PUBLIC_ORIGIN: 'https://subsift.example.com', HSTS: '1' })
    expect(
      (
        await post(
          hsts,
          'videos',
          { ids: [] },
          { origin: 'http://localhost:8787', host: 'localhost:8787' },
        )
      ).status,
    ).toBe(403)
  })
})

describe('logging', () => {
  it('logs one line per request without ids or addresses', async () => {
    const s = setup()
    await channels(s, [channelId(1), 'junk'])
    await s.app.request(`/api/v1/${channelId(1)}`)
    await s.app.request('/api/v1/health')
    expect(s.logs).toHaveLength(2)
    expect(s.logs[0]).toMatch(/^POST \/api\/v1\/channels 200 \d+ms ids=2$/)
    expect(s.logs[1]).toMatch(/^GET \/api\/\* 404 \d+ms ids=0$/)
    expect(s.logs.join()).not.toContain('203.0.113')
    expect(s.logs.join()).not.toContain('UC0')
  })
})

describe('OAuth testing status', () => {
  it('says so only with OAUTH_TESTING=1 and bulk unsubscribe set up', async () => {
    const oauth = { OAUTH_CLIENT_ID: 'test-client', OAUTH_CLIENT_SECRET: 'test-secret' }
    const read = async (env: Record<string, string>) =>
      (await (await setup(env).app.request('/api/v1/config')).json()) as CloudConfig
    expect((await read({ ...oauth, OAUTH_TESTING: '1' })).oauthTesting).toBe(true)
    expect((await read(oauth)).oauthTesting).toBeUndefined()
    expect((await read({ OAUTH_TESTING: '1' })).oauthTesting).toBeUndefined()
  })
})

describe('support link', () => {
  it('passes an https SUPPORT_URL through and drops anything else', async () => {
    const on = setup({ SUPPORT_URL: 'https://example.com/tip' })
    const a = (await (await on.app.request('/api/v1/config')).json()) as CloudConfig
    expect(a.supportUrl).toBe('https://example.com/tip')
    const bad = setup({ SUPPORT_URL: 'javascript:alert(1)' })
    const b = (await (await bad.app.request('/api/v1/config')).json()) as CloudConfig
    expect(b.supportUrl).toBeUndefined()
  })
})

describe('unsubscribe quota estimate', () => {
  const quota = async (s: Setup) => {
    const res = await s.app.request('/api/v1/quota')
    return (await res.json()) as Record<string, unknown>
  }

  it('starts from the project quota minus what lookups and unsubscribe spent', async () => {
    const s = setup({ PROJECT_QUOTA: '10000', UNSUB_DAILY_UNITS: '10000' })
    expect(await quota(s)).toEqual({ version: 1, unitsLeft: 10_000, dailyUnits: 10_000 })
    await channels(s, [channelId(1)])
    expect((await quota(s)).unitsLeft).toBe(10_000 - spent(s))
    s.store.addUnsubUnits(pacificDay(s.clock.now), 50)
    expect((await quota(s)).unitsLeft).toBe(10_000 - spent(s) - 50)
    s.clock.now += DAY
    expect((await quota(s)).unitsLeft).toBe(10_000)
  })

  it("never goes past bulk unsubscribe's own share", async () => {
    // Default share: PROJECT_QUOTA − DAILY_QUOTA = 3000.
    const s = setup()
    expect((await quota(s)).unitsLeft).toBe(3000)
    await channels(s, [channelId(1)])
    expect((await quota(s)).unitsLeft).toBe(3000) // lookups use their own share
    s.store.addUnsubUnits(pacificDay(s.clock.now), 1000)
    expect((await quota(s)).unitsLeft).toBe(2000)
    // Lookups that ate into the project leave less, whatever the share says.
    s.store.addUnits(pacificDay(s.clock.now), 8500)
    expect((await quota(s)).unitsLeft).toBe(10_000 - spent(s) - 1000)
  })

  it('reads zero once YouTube said the quota is gone', async () => {
    const t = setup()
    t.api.fail = { endpoint: '*', status: 403, reason: 'quotaExceeded' }
    await channels(t, [channelId(1)])
    expect((await quota(t)).unitsLeft).toBe(0)
  })

  it('no longer takes reports from the app', async () => {
    const s = setup()
    const res = await s.app.request('/api/v1/quota', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ units: 10_000, exhausted: true }),
    })
    expect(res.status).toBe(404)
    expect((await quota(s)).unitsLeft).toBe(3000)
  })
})
