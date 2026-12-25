// Static files, security headers, the ad host and fake mode.
import { gunzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { cspHeader, cspMeta } from '../../build/csp.ts'
import { createApp } from '../../cloud/app.ts'
import { loadConfig } from '../../cloud/config.ts'
import { fakeYouTube } from '../../cloud/fake.ts'
import { openStore } from '../../cloud/store.ts'
import { ADS_OFF, CHANNEL_ID_RE, VIDEO_ID_RE } from '../../src/lib/cloud-api.ts'
import type { ChannelsResponse, CloudConfig, VideosResponse } from '../../src/lib/cloud-api.ts'
import { channelIds, makeDist, NOW, post, setup, videoIds } from './helpers.ts'

let dist: Awaited<ReturnType<typeof makeDist>>
beforeAll(async () => {
  dist = await makeDist()
})
afterAll(() => dist.remove())

const ADS_ENV = {
  ADS_PROVIDER: 'adsense',
  ADS_CLIENT: 'ca-pub-0000000000000000',
  ADS_FRAME_ORIGIN: 'https://ads.example.com',
  ADS_SLOTS: JSON.stringify({
    summary: { unit: '1111111111', width: 320, height: 100 },
    insights: { unit: '2222222222', width: 300, height: 250 },
  }),
  PUBLIC_ORIGIN: 'https://subsift.example.com',
}

const site = (env: Record<string, string> = {}) => setup({ DIST_DIR: dist.dir, ...env })

describe('static files', () => {
  it('serves the app with security headers and cache rules', async () => {
    const s = site()
    const res = await s.app.request('/')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(res.headers.get('cache-control')).toBe('no-cache')
    expect(res.headers.get('content-security-policy')).toBe(cspHeader())
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=()')
    expect(res.headers.get('cross-origin-opener-policy')).toBe('same-origin-allow-popups')
    expect(res.headers.get('strict-transport-security')).toBeNull()
    expect(await res.text()).toContain(cspMeta())

    for (const file of ['/index.html', '/sw.js', '/version.json', '/manifest.webmanifest']) {
      expect((await s.app.request(file)).headers.get('cache-control')).toBe('no-cache')
    }
    const asset = await s.app.request('/assets/app-abc.js')
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  })

  it('serves the static documents without the extension', async () => {
    const s = site()
    for (const url of ['/terms', '/terms.html']) {
      const res = await s.app.request(url)
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8')
    }
    expect((await s.app.request('/terms/')).status).toBe(404)
  })

  it('compresses text and sends HSTS when asked', async () => {
    const s = site({ HSTS: '1' })
    const res = await s.app.request('/assets/app-abc.js', {
      headers: { 'Accept-Encoding': 'gzip' },
    })
    expect(res.headers.get('content-encoding')).toBe('gzip')
    expect(res.headers.get('strict-transport-security')).toBe('max-age=31536000')
    expect(gunzipSync(await res.arrayBuffer()).toString()).toContain('export {}')
  })

  it('refuses what is not part of the app', async () => {
    const s = site()
    for (const url of ['/dev.html', '/dev', '/nope', '/assets', '/%2e%2e%2fpackage.json']) {
      expect((await s.app.request(url)).status).toBe(404)
    }
    expect((await s.app.request('/', { method: 'POST' })).status).toBe(405)
    expect((await s.app.request('/%00')).status).toBe(400)
    const head = await s.app.request('/', { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
  })

  it('says so when the app is not built', async () => {
    const s = setup({ DIST_DIR: `${dist.dir}/missing` })
    const res = await s.app.request('/')
    expect(res.status).toBe(503)
    expect(await res.text()).toContain('npm run build')
  })
})

describe('ads', () => {
  it('turns on only with a complete configuration', () => {
    const ads = (env: Record<string, string>) => loadConfig({ YT_API_KEY: 'test-key', ...env })
    expect(ads(ADS_ENV).config.app.ads).toMatchObject({ enabled: true })
    expect(ads(ADS_ENV).warnings).toEqual([])
    for (const broken of [
      { ADS_PROVIDER: 'other' },
      { ADS_CLIENT: 'nope' },
      { ADS_FRAME_ORIGIN: 'http://ads.example.com' },
      { ADS_FRAME_ORIGIN: 'https://ads.example.com:99999' },
      { ADS_FRAME_ORIGIN: 'https://ads.example.com:65536' },
      { ADS_FRAME_ORIGIN: 'https://999.999.999.999' },
      { ADS_FRAME_ORIGIN: 'https://subsift.example.com' },
      { PUBLIC_ORIGIN: '' },
      { ADS_SLOTS: '{' },
      { ADS_SLOTS: '{}' },
      { ADS_SLOTS: '{"deck":{"unit":"1111111111","width":1,"height":1}}' },
      { ADS_SLOTS: '{"summary":{"unit":"\\"><script>","width":1,"height":1}}' },
      { ADS_SLOTS: '{"summary":{"unit":"1111111111","width":0,"height":1}}' },
    ]) {
      const { config, warnings } = ads({ ...ADS_ENV, ...broken })
      expect(config.app.ads).toEqual(ADS_OFF)
      expect(warnings[0]).toMatch(/^ads are off/)
    }
  })

  it('lets the app frame the ad origin', async () => {
    const s = site(ADS_ENV)
    const res = await s.app.request('/', { headers: { host: 'subsift.example.com' } })
    expect(res.headers.get('content-security-policy')).toContain(
      'frame-src https://ads.example.com',
    )
    // The build had no frame origin: the server adds it to the page's own policy too.
    expect(await res.text()).toContain(cspMeta({ adFrameOrigin: 'https://ads.example.com' }))
    const config = (await (await s.app.request('/api/v1/config')).json()) as CloudConfig
    expect(config.ads).toMatchObject({
      provider: 'adsense',
      frameOrigin: 'https://ads.example.com',
    })
  })

  it('serves only the frame on the ad host', async () => {
    const s = site(ADS_ENV)
    const ad = (url: string, init: RequestInit = {}) =>
      s.app.request(url, { ...init, headers: { host: 'ads.example.com' } })

    const res = await ad('/frame?slot=summary')
    expect(res.status).toBe(200)
    const csp = res.headers.get('content-security-policy')!
    expect(csp).toContain('frame-ancestors https://subsift.example.com')
    expect(csp).toContain("default-src 'none'")
    expect(csp).not.toContain('kakao')
    const html = await res.text()
    expect(html).toContain('data-ad-client="ca-pub-0000000000000000" data-ad-slot="1111111111"')
    expect(html).toContain('pagead2.googlesyndication.com')
    expect(html).toContain(`"https://subsift.example.com"`)
    expect(html).toContain('type: \'subsift-ad\', slot: "summary"')

    for (const url of ['/', '/index.html', '/api/v1/config', '/frame', '/frame?slot=result']) {
      expect((await ad(url)).status).toBe(404)
    }
    expect((await ad('/frame?slot=__proto__')).status).toBe(404)
    expect((await ad('/api/v1/videos', { method: 'POST', body: '{"ids":[]}' })).status).toBe(404)
    // And the app host has no frame.
    expect((await s.app.request('/frame?slot=summary')).status).toBe(404)
  })

  it('renders an AdFit unit with only Kakao domains', async () => {
    const s = site({
      ...ADS_ENV,
      ADS_PROVIDER: 'adfit',
      ADS_SLOTS: '{"result":{"unit":"DAN-testtesttest","width":320,"height":100}}',
    })
    const res = await s.app.request('/frame?slot=result', {
      headers: { host: 'ads.example.com:443' },
    })
    const html = await res.text()
    expect(html).toContain('data-ad-unit="DAN-testtesttest" data-ad-width="320"')
    expect(html).toContain('https://t1.daumcdn.net/kas/static/ba.min.js')
    expect(res.headers.get('content-security-policy')).not.toContain('google')
    const config = (await (await s.app.request('/api/v1/config')).json()) as CloudConfig
    expect(config.ads).toMatchObject({ client: '' })
  })

  it('has no ad host when ads are off', async () => {
    const s = site()
    const res = await s.app.request('/', { headers: { host: 'ads.example.com' } })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-security-policy')).not.toContain('frame-src')
  })
})

describe('fake mode', () => {
  it('answers like the real thing without a key or network', async () => {
    const { config } = loadConfig({ YT_FAKE: '1', YT_API_KEY: 'test-key' })
    expect(config.fake).toBe(true)
    expect(config.app.apiKey).toBe('fake')
    const s = setup()
    const app = createApp({
      config: config.app,
      store: openStore(':memory:'),
      fetch: fakeYouTube(() => NOW),
      now: () => NOW,
    })
    const fake = { ...s, app }
    const ids = channelIds(40)
    const a = (await (await post(fake, 'channels', { ids })).json()) as ChannelsResponse
    expect(a.pending).toEqual([])
    expect(Object.keys(a.channels)).toHaveLength(40)
    const found = Object.values(a.channels).filter((c) => c.found)
    expect(found.length).toBeGreaterThan(30)
    for (const c of found) {
      expect(c.thumbnailUrl).toMatch(/^data:image\/svg\+xml,/)
      for (const u of c.recentUploads!) {
        expect(u.id).toMatch(VIDEO_ID_RE)
        expect(u.durationSec).toBeGreaterThan(0)
      }
    }
    expect(Object.keys(a.channels).every((id) => CHANNEL_ID_RE.test(id))).toBe(true)
    const v = (await (await post(fake, 'videos', { ids: videoIds(40) })).json()) as VideosResponse
    expect(Object.keys(v.durations)).toHaveLength(40)
    expect(v.pending).toEqual([])
  })
})
