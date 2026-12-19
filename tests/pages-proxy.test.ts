import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { onRequest, proxyRequest } from '../functions/api/[[path]].ts'
import type { ProxyEnv } from '../functions/api/[[path]].ts'
import { PROXY_HEADERS } from '../src/lib/cloud-api.ts'

const ENV: ProxyEnv = {
  API_ORIGIN: 'https://api-origin.example.com',
  PROXY_SECRET: 'test-proxy-secret',
  ACCESS_CLIENT_ID: 'test-access-id.access',
  ACCESS_CLIENT_SECRET: 'test-access-secret',
}

/** A fetch that records what the proxy sent and answers with `reply`. */
function recorder(reply: () => Response = () => Response.json({ ok: true })) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetchFn = async (input: Request | string | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} })
    return reply()
  }
  return { calls, fetchFn }
}

const sent = (init: RequestInit) => new Headers(init.headers)

describe('proxyRequest', () => {
  it('answers 503 without API_ORIGIN (preview deployments) and never calls out', async () => {
    const { calls, fetchFn } = recorder()
    for (const env of [{}, { ...ENV, API_ORIGIN: '' }, { ...ENV, API_ORIGIN: 'http://x.test' }]) {
      const res = await proxyRequest(
        new Request('https://app.example.com/api/v1/config'),
        env,
        fetchFn,
      )
      expect(res.status).toBe(503)
      expect(res.headers.get('content-type')).toMatch(/json/)
      expect(await res.json()).toEqual({ error: 'unavailable' })
    }
    expect(calls).toEqual([])
  })

  it('keeps the path and query and always goes to the tunnel host', async () => {
    const { calls, fetchFn } = recorder()
    const env = { ...ENV, API_ORIGIN: 'https://api-origin.example.com/ignored/' }
    await proxyRequest(
      new Request('https://app.example.com/api/v1/auth/start?back=x'),
      env,
      fetchFn,
    )
    await proxyRequest(new Request('https://app.example.com/api//evil.example/x'), env, fetchFn)
    expect(calls.map((c) => c.url)).toEqual([
      'https://api-origin.example.com/api/v1/auth/start?back=x',
      'https://api-origin.example.com/api//evil.example/x',
    ])
  })

  it('does not follow redirects and passes Location and every Set-Cookie back', async () => {
    const { calls, fetchFn } = recorder(() => {
      const h = new Headers({ location: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' })
      h.append('set-cookie', 'a=1; Path=/api/v1/; HttpOnly; Secure; SameSite=Lax')
      h.append('set-cookie', 'b=2; Path=/api/v1/; HttpOnly; Secure; SameSite=Lax')
      return new Response(null, { status: 302, headers: h })
    })
    const res = await proxyRequest(
      new Request('https://app.example.com/api/v1/auth/start'),
      ENV,
      fetchFn,
    )
    expect(calls[0].init.redirect).toBe('manual')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://accounts.google.com/o/oauth2/v2/auth?x=1')
    expect(res.headers.getSetCookie()).toEqual([
      'a=1; Path=/api/v1/; HttpOnly; Secure; SameSite=Lax',
      'b=2; Path=/api/v1/; HttpOnly; Secure; SameSite=Lax',
    ])
  })

  it('drops address and proxy headers the client sent, adds its own and the Access token', async () => {
    const { calls, fetchFn } = recorder()
    const req = new Request('https://app.example.com/api/v1/channels', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: 'subsift_session=s1',
        origin: 'https://app.example.com',
        'cf-connecting-ip': '203.0.113.7',
        'cf-ipcountry': 'KR',
        'x-forwarded-for': '198.51.100.1',
        'x-real-ip': '198.51.100.2',
        'true-client-ip': '198.51.100.3',
        forwarded: 'for=198.51.100.4',
        [PROXY_HEADERS.clientIp]: '198.51.100.5',
        [PROXY_HEADERS.secret]: 'guessed',
        'cf-access-client-id': 'someone-else',
        'cf-access-client-secret': 'someone-else',
      },
      body: JSON.stringify({ ids: ['UC_test'] }),
    })
    await proxyRequest(req, ENV, fetchFn)
    const h = sent(calls[0].init)
    expect(h.get(PROXY_HEADERS.clientIp)).toBe('203.0.113.7')
    expect(h.get(PROXY_HEADERS.secret)).toBe('test-proxy-secret')
    expect(h.get('cf-access-client-id')).toBe('test-access-id.access')
    expect(h.get('cf-access-client-secret')).toBe('test-access-secret')
    for (const name of [
      'x-forwarded-for',
      'x-real-ip',
      'true-client-ip',
      'forwarded',
      'cf-connecting-ip',
      'cf-ipcountry',
      'host',
    ]) {
      expect(h.has(name), name).toBe(false)
    }
    // What the server needs: the session, the Origin check, the body type.
    expect(h.get('cookie')).toBe('subsift_session=s1')
    expect(h.get('origin')).toBe('https://app.example.com')
    expect(h.get('content-type')).toBe('application/json')
    expect(calls[0].init.method).toBe('POST')
  })

  it('sends no client address when Cloudflare gave none, and no empty secrets', async () => {
    const { calls, fetchFn } = recorder()
    const req = new Request('https://app.example.com/api/v1/config', {
      headers: { [PROXY_HEADERS.clientIp]: '198.51.100.5' },
    })
    await proxyRequest(req, { API_ORIGIN: ENV.API_ORIGIN }, fetchFn)
    const h = sent(calls[0].init)
    expect(h.has(PROXY_HEADERS.clientIp)).toBe(false)
    expect(h.has(PROXY_HEADERS.secret)).toBe(false)
    expect(h.has('cf-access-client-id')).toBe(false)
    expect(calls[0].init.body).toBeNull()
  })

  it('answers 502 JSON when the tunnel cannot be reached', async () => {
    const res = await proxyRequest(
      new Request('https://app.example.com/api/v1/config'),
      ENV,
      async () => {
        throw new TypeError('fetch failed')
      },
    )
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'unavailable' })
  })
})

describe('proxyRequest with a real fetch', () => {
  // A local stand-in for the tunnel: echoes the request, or redirects on /api/v1/auth/start.
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      if (req.url === '/api/v1/auth/start') {
        res.writeHead(302, {
          location: 'https://accounts.google.com/o/oauth2/v2/auth',
          'set-cookie': ['state=1; Path=/api/v1/; HttpOnly', 'other=2; Path=/api/v1/'],
        })
        return res.end()
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ method: req.method, url: req.url, body, headers: req.headers }))
    })
  })
  let origin = ''
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => new Promise<void>((r) => server.close(() => r())))

  /** Lets the test reach the plain-http stand-in while API_ORIGIN stays https. */
  const local = (input: Request | string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    return fetch(`${origin}${url.pathname}${url.search}`, init)
  }

  it('streams a POST body through', async () => {
    const res = await proxyRequest(
      new Request('https://app.example.com/api/v1/videos?x=1', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '2001:db8::1' },
        body: JSON.stringify({ ids: ['test-video'] }),
      }),
      ENV,
      local,
    )
    const echo = (await res.json()) as {
      method: string
      url: string
      body: string
      headers: Record<string, string>
    }
    expect(echo.method).toBe('POST')
    expect(echo.url).toBe('/api/v1/videos?x=1')
    expect(JSON.parse(echo.body)).toEqual({ ids: ['test-video'] })
    expect(echo.headers[PROXY_HEADERS.clientIp]).toBe('2001:db8::1')
  })

  it('returns the 302 itself, with both cookies', async () => {
    const res = await proxyRequest(
      new Request('https://app.example.com/api/v1/auth/start'),
      ENV,
      local,
    )
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(res.headers.getSetCookie()).toHaveLength(2)
  })
})

describe('onRequest', () => {
  it('answers from the Pages context (503 without settings)', async () => {
    const res = await onRequest({
      request: new Request('https://app.example.com/api/v1/config'),
      env: {},
    })
    expect(res.status).toBe(503)
  })
})
