import { describe, expect, it } from 'vitest'
import { CORS_MAX_AGE_S } from '../../cloud/app.ts'
import { loadConfig } from '../../cloud/config.ts'
import { channelId, post, setup } from './helpers.ts'

const APP = 'https://app.example.com'
const API = 'https://api.app.example.com'
const split = (env: Record<string, string> = {}) =>
  setup({ PUBLIC_ORIGIN: API, APP_ORIGIN: APP, ...env })

const preflight = (s: ReturnType<typeof setup>, origin: string, path = '/api/v1/channels') =>
  s.app.request(path, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
  })

describe('CORS for the app on APP_ORIGIN', () => {
  it('answers the preflight of that one origin with what the app needs', async () => {
    const res = await preflight(split(), APP)
    expect(res.status).toBe(204)
    expect(Object.fromEntries(res.headers)).toMatchObject({
      'access-control-allow-origin': APP,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, POST',
      'access-control-allow-headers': 'Content-Type',
      'access-control-max-age': String(CORS_MAX_AGE_S),
    })
    expect(res.headers.get('vary')).toMatch(/Origin/)
  })

  it('reads and lookups from the app get the headers; the cookie may go along', async () => {
    const s = split()
    const config = await s.app.request('/api/v1/config', { headers: { Origin: APP } })
    expect(config.headers.get('access-control-allow-origin')).toBe(APP)
    expect(config.headers.get('access-control-allow-credentials')).toBe('true')
    expect(config.headers.get('vary')).toMatch(/Origin/)
    const res = await post(s, 'channels', { ids: [channelId(1)] }, { origin: APP })
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBe(APP)
  })

  it('gives no CORS headers to any other origin, and refuses their POSTs', async () => {
    const s = split()
    for (const origin of ['https://evil.example', 'https://app.example.com.evil.example', 'null']) {
      const pre = await preflight(s, origin)
      expect(pre.headers.get('access-control-allow-origin')).toBeNull()
      expect(pre.headers.get('access-control-allow-credentials')).toBeNull()
      const get = await s.app.request('/api/v1/config', { headers: { Origin: origin } })
      expect(get.headers.get('access-control-allow-origin')).toBeNull()
      expect(get.headers.get('vary')).toMatch(/Origin/)
      const res = await post(s, 'channels', { ids: [] }, { origin, host: 'api.app.example.com' })
      expect(res.status).toBe(403)
      expect(res.headers.get('access-control-allow-origin')).toBeNull()
    }
    // http:// of the same host is another origin too.
    const res = await post(s, 'videos', { ids: [] }, { origin: 'http://app.example.com' })
    expect(res.status).toBe(403)
  })

  it('error answers carry the headers so the app can read them (400, 404, 429, 500)', async () => {
    const s = split({ RATE_PER_MINUTE: '1' })
    const bad = await post(s, 'channels', 'not json', { origin: APP })
    expect(bad.status).toBe(400)
    expect(bad.headers.get('access-control-allow-origin')).toBe(APP)
    const missing = await s.app.request('/api/v1/nope', { headers: { Origin: APP } })
    expect(missing.status).toBe(404)
    expect(missing.headers.get('access-control-allow-origin')).toBe(APP)
    await post(s, 'channels', { ids: [] }, { origin: APP })
    const limited = await post(s, 'channels', { ids: [] }, { origin: APP })
    expect(limited.status).toBe(429)
    expect(limited.headers.get('access-control-allow-origin')).toBe(APP)
    expect(limited.headers.get('access-control-expose-headers')).toMatch(/Retry-After/)
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0)
    s.store.close()
    const broken = await s.app.request('/api/v1/quota', { headers: { Origin: APP } })
    expect(broken.status).toBe(500)
    expect(broken.headers.get('access-control-allow-origin')).toBe(APP)
  })

  it('serves the API only: the root points at the app, no second copy of it', async () => {
    const s = split()
    const root = await s.app.request('/')
    expect(root.status).toBe(302)
    expect(root.headers.get('location')).toBe(`${APP}/`)
    expect((await s.app.request('/index.html')).status).toBe(404)
    expect((await s.app.request('/assets/app.js')).status).toBe(404)
  })
})

describe('without APP_ORIGIN (the app on this server)', () => {
  it('sends no CORS headers at all (SPEC 개인정보 제약 9)', async () => {
    const s = setup({ PUBLIC_ORIGIN: 'https://subsift.example.com' })
    const pre = await preflight(s, APP)
    expect(pre.headers.get('access-control-allow-origin')).toBeNull()
    const res = await post(s, 'channels', { ids: [] }, { origin: APP })
    expect(res.status).toBe(403)
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
    const ok = await post(s, 'channels', { ids: [] }, { origin: 'https://subsift.example.com' })
    expect(ok.status).toBe(200)
    expect(ok.headers.get('access-control-allow-origin')).toBeNull()
    expect(ok.headers.get('vary') ?? '').not.toMatch(/Origin/)
  })
})

describe('APP_ORIGIN setting', () => {
  it('takes an https origin, or http on this machine; anything else is ignored', () => {
    const app = (v: string) => loadConfig({ APP_ORIGIN: v })
    expect(app('https://app.example.com/').config.app.appOrigin).toBe(APP)
    expect(app('http://localhost:4173').config.app.appOrigin).toBe('http://localhost:4173')
    const http = app('http://app.example.com')
    expect(http.config.app.appOrigin).toBe('')
    expect(http.warnings.join()).toMatch(/APP_ORIGIN/)
    expect(app('').config.app.appOrigin).toBe('')
  })

  it('the ad frame is for the app, wherever it is', () => {
    const ads = {
      ADS_PROVIDER: 'adfit',
      ADS_FRAME_ORIGIN: 'https://ads.example.com',
      ADS_SLOTS: '{"summary":{"unit":"DAN-test1234","width":320,"height":100}}',
    }
    const { config } = loadConfig({ PUBLIC_ORIGIN: API, APP_ORIGIN: APP, ...ads })
    expect(config.app.ads.enabled).toBe(true)
    const same = loadConfig({ PUBLIC_ORIGIN: API, APP_ORIGIN: 'https://ads.example.com', ...ads })
    expect(same.config.app.ads.enabled).toBe(false)
  })
})
