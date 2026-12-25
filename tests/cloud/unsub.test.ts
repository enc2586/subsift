import { describe, expect, it } from 'vitest'
import { pacificDay } from '../../cloud/channel-cache.ts'
import { createApp } from '../../cloud/app.ts'
import { loadConfig } from '../../cloud/config.ts'
import { fakeYouTube } from '../../cloud/fake.ts'
import { openStore } from '../../cloud/store.ts'
import type { FetchFn } from '../../cloud/youtube.ts'
import { NOW, channelId } from './helpers.ts'

const DAY = 86400_000
const ORIGIN = 'https://subsift.example.com'
const TOKEN = 'test-access-token'

interface GoogleCall {
  url: URL
  method: string
  body: string
  auth: string | null
  signal: AbortSignal | undefined
}

/** Google's token endpoint and the YouTube calls of the flow, with `subs` subscriptions. */
function fakeGoogle(subs: string[]) {
  const g = {
    calls: [] as GoogleCall[],
    subs: new Set(subs),
    channel: { id: channelId(900), title: 'Test Channel' } as { id: string; title: string } | null,
    scope: 'https://www.googleapis.com/auth/youtube',
    /** Status YouTube answers every subscriptions.delete with (204 = fine). */
    deleteStatus: 204,
    deleteReason: '',
    /** When set, YouTube API calls reject with this error (simulates network/timeout failure). */
    ytThrow: null as unknown,
    fetch: (async (input, init) => {
      const url = new URL(String(input))
      const call: GoogleCall = {
        url,
        method: init?.method ?? 'GET',
        body: init?.body ? String(init.body) : '',
        auth: new Headers(init?.headers).get('Authorization'),
        signal: init?.signal ?? undefined,
      }
      g.calls.push(call)
      if (url.host === 'oauth2.googleapis.com' && url.pathname === '/token') {
        return Response.json({ access_token: TOKEN, expires_in: 3599, scope: g.scope })
      }
      if (url.host === 'oauth2.googleapis.com') return new Response(null, { status: 200 })
      if (g.ytThrow) throw g.ytThrow
      const endpoint = url.pathname.split('/').pop()
      if (endpoint === 'channels') {
        return Response.json({
          items: g.channel ? [{ id: g.channel.id, snippet: { title: g.channel.title } }] : [],
        })
      }
      if (endpoint === 'subscriptions' && call.method === 'DELETE') {
        if (g.deleteStatus !== 204) {
          return Response.json(
            { error: { errors: [{ reason: g.deleteReason }], message: 'nope' } },
            { status: g.deleteStatus },
          )
        }
        const ch = url.searchParams.get('id')!.replace(/^s-/, '')
        if (!g.subs.delete(ch)) return Response.json({ error: {} }, { status: 404 })
        return new Response(null, { status: 204 })
      }
      if (endpoint === 'subscriptions') {
        // Two a page, to see the paging.
        const all = [...g.subs]
        const page = Number(url.searchParams.get('pageToken') ?? 0)
        const next = page + 2 < all.length ? String(page + 2) : undefined
        return Response.json({
          ...(next ? { nextPageToken: next } : {}),
          items: all
            .slice(page, page + 2)
            .map((ch) => ({ id: `s-${ch}`, snippet: { resourceId: { channelId: ch } } })),
        })
      }
      return new Response(null, { status: 404 })
    }) as FetchFn,
  }
  return g
}

function setup(
  env: Record<string, string> = {},
  subs = [channelId(1), channelId(2), channelId(3)],
) {
  const { config } = loadConfig({
    YT_API_KEY: 'test-key',
    OAUTH_CLIENT_ID: 'test-client.apps.googleusercontent.com',
    OAUTH_CLIENT_SECRET: 'test-secret',
    PUBLIC_ORIGIN: ORIGIN,
    ...env,
  })
  const google = fakeGoogle(subs)
  const store = openStore(':memory:')
  const clock = { now: NOW }
  const logs: string[] = []
  const app = createApp({
    config: config.app,
    store,
    fetch: google.fetch,
    now: () => clock.now,
    socketAddress: () => '203.0.113.1',
    log: (l) => logs.push(l),
  })
  /** A browser: keeps cookies between requests. */
  const jar = new Map<string, string>()
  const request = async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (jar.size) headers.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '))
    const res = await app.request(path, { ...init, headers })
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(';')
      const [k, v] = pair.split('=')
      if (attrs.some((a) => /max-age=0/i.test(a.trim())) || v === '') jar.delete(k)
      else jar.set(k, v)
    }
    return res
  }
  const postJson = (path: string, body: unknown = {}, headers: Record<string, string> = {}) =>
    request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...headers },
      body: JSON.stringify(body),
    })
  const spent = () => store.unsubUnits(pacificDay(clock.now)).units

  /** Start → Google (skipped) → callback. Returns where the browser lands. */
  const signIn = async (query: Record<string, string> = {}) => {
    const start = await request('/api/v1/auth/start')
    const consent = new URL(start.headers.get('location')!)
    const state = consent.searchParams.get('state')!
    const back = await request(
      `/api/v1/auth/callback?${new URLSearchParams({ state, code: 'test-code', ...query })}`,
    )
    return { start, consent, back: back.headers.get('location') }
  }
  return { app, google, store, clock, logs, jar, request, postJson, spent, signIn }
}

type S = ReturnType<typeof setup>
const account = async (s: S) =>
  (await (await s.request('/api/v1/unsub/account')).json()) as Record<string, unknown>
const list = (s: S) => s.postJson('/api/v1/unsub/subscriptions')
const unsub = async (s: S, ch: string) => {
  const res = await s.postJson('/api/v1/unsub/delete', { channelId: ch })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}
const deletes = (s: S) => s.google.calls.filter((c) => c.method === 'DELETE')

describe('sign-in', () => {
  it("sends the browser to Google's consent page with PKCE and a state cookie", async () => {
    const s = setup()
    const { start, consent } = await s.signIn()
    expect(start.status).toBe(302)
    expect(consent.origin + consent.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    const q = Object.fromEntries(consent.searchParams)
    expect(q).toMatchObject({
      client_id: 'test-client.apps.googleusercontent.com',
      redirect_uri: `${ORIGIN}/api/v1/auth/callback`,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube',
      access_type: 'online',
      prompt: 'select_account',
      code_challenge_method: 'S256',
    })
    expect(q.state).toMatch(/^[\w-]{40,}$/)
    expect(q.code_challenge).toMatch(/^[\w-]{40,}$/)
    expect(consent.searchParams.has('client_secret')).toBe(false)
    const cookie = start.headers.getSetCookie().join('\n')
    expect(cookie).toMatch(/subsift_signin=.*HttpOnly/)
    expect(cookie).toMatch(/Secure/)
    expect(cookie).toMatch(/SameSite=Lax/)
  })

  it('exchanges the code on the server and gives the browser only a session cookie', async () => {
    const s = setup()
    const { consent, back } = await s.signIn()
    expect(back).toBe('/?signin=ok#result')
    const exchange = s.google.calls.find((c) => c.url.pathname === '/token')!
    const form = new URLSearchParams(exchange.body)
    expect(form.get('client_secret')).toBe('test-secret')
    expect(form.get('code')).toBe('test-code')
    expect(form.get('redirect_uri')).toBe(`${ORIGIN}/api/v1/auth/callback`)
    // The verifier matches the challenge sent to Google.
    const { pkceChallenge } = await import('../../cloud/google-auth.ts')
    expect(pkceChallenge(form.get('code_verifier')!)).toBe(
      consent.searchParams.get('code_challenge'),
    )
    expect([...s.jar.keys()]).toEqual(['subsift_session'])
    expect(s.jar.get('subsift_session')).not.toContain(TOKEN)
    expect(await account(s)).toEqual({
      version: 1,
      signedIn: true,
      perDay: 30,
      leftToday: 30,
      expiresAt: NOW + 3599_000,
      channel: { id: channelId(900), title: 'Test Channel', thumbnailUrl: '' },
    })
  })

  it('refuses a callback without the matching state cookie (another site started it)', async () => {
    const s = setup()
    const start = await s.request('/api/v1/auth/start')
    const state = new URL(start.headers.get('location')!).searchParams.get('state')!
    s.jar.clear()
    const back = await s.request(`/api/v1/auth/callback?state=${state}&code=x`)
    expect(back.headers.get('location')).toBe('/?signin=failed#result')
    expect(s.google.calls).toHaveLength(0)
    // A state is good for one callback only.
    const t = setup()
    const first = await t.signIn()
    expect(first.back).toBe('/?signin=ok#result')
    const again = await t.request(
      `/api/v1/auth/callback?state=${first.consent.searchParams.get('state')}&code=x`,
    )
    expect(again.headers.get('location')).toBe('/?signin=failed#result')
  })

  it('says why when the user refuses or leaves YouTube unchecked', async () => {
    const s = setup()
    expect((await s.signIn({ error: 'access_denied' })).back).toBe('/?signin=denied#result')
    s.google.scope = 'openid'
    expect((await s.signIn()).back).toBe('/?signin=scope#result')
    expect(s.google.calls.some((c) => c.url.pathname === '/revoke')).toBe(true)
    expect((await account(s)).signedIn).toBe(false)
  })

  it('expires the state after 10 minutes and the session with the token', async () => {
    const s = setup()
    const start = await s.request('/api/v1/auth/start')
    const state = new URL(start.headers.get('location')!).searchParams.get('state')!
    s.clock.now += 11 * 60_000
    const back = await s.request(`/api/v1/auth/callback?state=${state}&code=x`)
    expect(back.headers.get('location')).toBe('/?signin=failed#result')

    await s.signIn()
    expect((await account(s)).signedIn).toBe(true)
    s.clock.now += 3600_000
    expect((await account(s)).signedIn).toBe(false)
  })

  it('hides the feature and sends sign-ins back without the client secret', async () => {
    const s = setup({ OAUTH_CLIENT_SECRET: '' })
    const config = await (await s.request('/api/v1/config')).json()
    expect(config).toMatchObject({ bulkUnsubscribe: false })
    const start = await s.request('/api/v1/auth/start')
    expect(start.headers.get('location')).toBe('/?signin=failed#result')
  })

  it('builds the redirect from the Host when there is no PUBLIC_ORIGIN', async () => {
    const s = setup({ PUBLIC_ORIGIN: '' })
    const at = async (host: string) => {
      const res = await s.request('/api/v1/auth/start', { headers: { Host: host } })
      return new URL(res.headers.get('location')!).searchParams.get('redirect_uri')
    }
    expect(await at('box.tailnet.ts.net:8443')).toBe(
      'https://box.tailnet.ts.net:8443/api/v1/auth/callback',
    )
    expect(await at('localhost:4180')).toBe('http://localhost:4180/api/v1/auth/callback')
  })
})

describe('the app on another origin (APP_ORIGIN)', () => {
  const API = 'https://api.app.example.com'
  const APP = 'https://app.example.com'
  const split = () => setup({ PUBLIC_ORIGIN: API, APP_ORIGIN: APP })

  it('signs in on the API host and sends the browser back to the app', async () => {
    const s = split()
    const { start, consent, back } = await s.signIn()
    expect(consent.searchParams.get('redirect_uri')).toBe(`${API}/api/v1/auth/callback`)
    expect(back).toBe(`${APP}/?signin=ok#result`)
    // Host-only cookies on the API host: no Domain, so the app's host never gets them.
    for (const c of start.headers.getSetCookie()) {
      expect(c).not.toMatch(/Domain=/i)
      expect(c).toMatch(/HttpOnly/)
      expect(c).toMatch(/Secure/)
      expect(c).toMatch(/SameSite=Lax/)
      expect(c).toMatch(/Path=\/api\/v1\//)
    }
  })

  it('sends every way back to the app, never to an address from the request', async () => {
    const s = setup({ PUBLIC_ORIGIN: API, APP_ORIGIN: APP, OAUTH_CLIENT_SECRET: '' })
    const start = await s.request('/api/v1/auth/start?backTo=https://evil.example', {
      headers: { Host: 'evil.example', Referer: 'https://evil.example/' },
    })
    expect(start.headers.get('location')).toBe(`${APP}/?signin=failed#result`)
    const t = split()
    const back = await t.request('/api/v1/auth/callback?state=nope&code=x')
    expect(back.headers.get('location')).toBe(`${APP}/?signin=failed#result`)
  })

  it('takes POSTs with the session cookie from the app and refuses other sites', async () => {
    const s = split()
    await s.signIn()
    const ok = await s.postJson('/api/v1/unsub/subscriptions', {}, { Origin: APP })
    expect(ok.status).toBe(200)
    expect(ok.headers.get('access-control-allow-origin')).toBe(APP)
    expect(ok.headers.get('access-control-allow-credentials')).toBe('true')
    const evil = await s.postJson(
      '/api/v1/unsub/subscriptions',
      {},
      { Origin: 'https://evil.example' },
    )
    expect(evil.status).toBe(403)
    expect(evil.headers.get('access-control-allow-origin')).toBeNull()
    const signOut = await s.postJson('/api/v1/auth/signout', {}, { Origin: APP })
    expect(signOut.status).toBe(200)
    expect((await account(s)).signedIn).toBe(false)
  })
})

describe('bulk unsubscribe', () => {
  it('lists the subscriptions page by page and counts a unit a page', async () => {
    const s = setup()
    await s.signIn()
    const before = s.spent() // the account check at sign-in: 1
    const res = await list(s)
    expect(await res.json()).toEqual({
      version: 1,
      channelIds: [channelId(1), channelId(2), channelId(3)],
    })
    expect(s.spent() - before).toBe(2)
    const yt = s.google.calls.filter((c) => c.url.host === 'www.googleapis.com')
    expect(yt.every((c) => c.auth === `Bearer ${TOKEN}`)).toBe(true)
  })

  it('needs a session, a listed account and a valid channel id', async () => {
    const s = setup()
    expect((await list(s)).status).toBe(401)
    expect((await unsub(s, channelId(1))).body.error).toBe('auth')
    await s.signIn()
    expect((await unsub(s, channelId(1))).body.error).toBe('not_listed')
    await list(s)
    expect((await unsub(s, 'UCnope')).status).toBe(400)
    expect(deletes(s)).toHaveLength(0)
  })

  it('unsubscribes by channel id, and answers not_subscribed without calling YouTube', async () => {
    const s = setup()
    await s.signIn()
    await list(s)
    const before = s.spent()
    expect(await unsub(s, channelId(2))).toEqual({
      status: 200,
      body: { version: 1, result: 'done', leftToday: 29 },
    })
    expect(deletes(s).map((c) => c.url.searchParams.get('id'))).toEqual([`s-${channelId(2)}`])
    expect(s.spent() - before).toBe(50)
    // Already done, or never subscribed: free.
    expect((await unsub(s, channelId(2))).body.result).toBe('not_subscribed')
    expect((await unsub(s, channelId(7))).body.result).toBe('not_subscribed')
    expect(deletes(s)).toHaveLength(1)
  })

  it('holds an account to its daily share, across sign-ins, until the next Pacific day', async () => {
    const subs = [1, 2, 3, 4].map(channelId)
    const s = setup({ UNSUB_PER_DAY: '2' }, subs)
    await s.signIn()
    await list(s)
    expect((await unsub(s, subs[0])).body.leftToday).toBe(1)
    expect((await unsub(s, subs[1])).body.leftToday).toBe(0)
    const third = await unsub(s, subs[2])
    expect(third).toMatchObject({ status: 429, body: { error: 'account_limit' } })
    expect(deletes(s)).toHaveLength(2)

    // Signing out and in again is the same account.
    await s.postJson('/api/v1/auth/signout')
    await s.signIn()
    expect((await account(s)).leftToday).toBe(0)
    await list(s)
    expect((await unsub(s, subs[2])).body.error).toBe('account_limit')

    // Another account has its own share.
    s.google.channel = { id: channelId(901), title: 'Other' }
    await s.signIn()
    await list(s)
    expect((await unsub(s, subs[2])).body.result).toBe('done')

    s.clock.now += DAY
    s.google.channel = { id: channelId(900), title: 'Test Channel' }
    await s.signIn()
    expect((await account(s)).leftToday).toBe(2)
  })

  it('keeps the account count by a keyed hash, never the channel id', async () => {
    const s = setup()
    await s.signIn()
    await list(s)
    await unsub(s, channelId(1))
    const day = pacificDay(s.clock.now)
    const { createHmac } = await import('node:crypto')
    const key = createHmac('sha256', s.store.secret('unsub-account'))
      .update(channelId(900))
      .digest('base64url')
    expect(s.store.accountDeletes(day, key)).toBe(1)
    expect(s.store.accountDeletes(day, channelId(900))).toBe(0)
    s.store.purgeAccounts(pacificDay(s.clock.now + DAY))
    expect(s.store.accountDeletes(day, key)).toBe(0)
  })

  it("stops at the project's quota, from our count or from YouTube", async () => {
    const s = setup({ PROJECT_QUOTA: '100', DAILY_QUOTA: '0' })
    await s.signIn()
    await list(s)
    expect((await unsub(s, channelId(1))).body.result).toBe('done') // 3 + 50 of 100
    expect((await unsub(s, channelId(2))).body.error).toBe('quota') // 47 left < 50
    expect(deletes(s)).toHaveLength(1)

    const t = setup()
    await t.signIn()
    await list(t)
    t.google.deleteStatus = 403
    t.google.deleteReason = 'quotaExceeded'
    const before = t.spent()
    expect(await unsub(t, channelId(1))).toMatchObject({ status: 503, body: { error: 'quota' } })
    expect(t.spent()).toBe(before) // refused calls cost nothing
    expect((await (await t.request('/api/v1/quota')).json()).unitsLeft).toBe(0)
    expect((await account(t)).leftToday).toBe(30)
  })

  it("keeps bulk unsubscribe within its own share of the project's quota", async () => {
    const subs = [1, 2, 3, 4].map(channelId)
    const s = setup({ UNSUB_DAILY_UNITS: '110', UNSUB_PER_DAY: '10' }, subs)
    await s.signIn()
    await list(s)
    expect((await unsub(s, subs[0])).body.result).toBe('done') // 3 + 50 of 110
    expect((await unsub(s, subs[1])).body.result).toBe('done') // 103 of 110
    expect(await unsub(s, subs[2])).toMatchObject({ status: 503, body: { error: 'quota' } })
    expect(deletes(s)).toHaveLength(2)
    expect(s.spent()).toBeLessThanOrEqual(110)
    // Another account shares the same share.
    s.google.channel = { id: channelId(901), title: 'Other' }
    await s.signIn()
    await list(s)
    expect((await unsub(s, subs[3])).body.error).toBe('quota')
    expect(deletes(s)).toHaveLength(2)
    expect(s.spent()).toBeLessThanOrEqual(110)
  })

  it('ends the session when Google no longer takes the token', async () => {
    const s = setup()
    await s.signIn()
    await list(s)
    s.google.deleteStatus = 401
    s.google.deleteReason = 'authError'
    expect((await unsub(s, channelId(1))).body.error).toBe('auth')
    expect((await account(s)).signedIn).toBe(false)
  })

  it('passes transient and permanent YouTube failures on', async () => {
    const s = setup()
    await s.signIn()
    await list(s)
    s.google.deleteStatus = 503
    s.google.deleteReason = 'backendError'
    expect(await unsub(s, channelId(1))).toMatchObject({ status: 502, body: { error: 'backend' } })
    s.google.deleteStatus = 403
    s.google.deleteReason = 'subscriptionForbidden'
    expect(await unsub(s, channelId(1))).toMatchObject({
      status: 403,
      body: { error: 'forbidden', reason: 'subscriptionForbidden' },
    })
  })

  it('passes an AbortSignal timeout on every YouTube API call and refunds on timeout', async () => {
    const s = setup()
    await s.signIn()
    await list(s)
    await unsub(s, channelId(1))
    const ytCalls = s.google.calls.filter((c) => c.url.host === 'www.googleapis.com')
    expect(ytCalls.length).toBeGreaterThanOrEqual(4) // channels, 2x subscriptions, delete
    for (const c of ytCalls) expect(c.signal).toBeInstanceOf(AbortSignal)

    const beforeSpent = s.spent()
    const beforeLeft = (await account(s)).leftToday
    s.google.ytThrow = new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    expect(await unsub(s, channelId(2))).toMatchObject({ status: 502, body: { error: 'backend' } })
    expect(s.spent()).toBe(beforeSpent)
    expect((await account(s)).leftToday).toBe(beforeLeft)
    expect((await list(s)).status).toBe(502)
  })

  it('signs out: revokes the token and forgets the session', async () => {
    const s = setup()
    await s.signIn()
    const res = await s.postJson('/api/v1/auth/signout')
    expect(await res.json()).toEqual({ ok: true })
    const revoke = s.google.calls.find((c) => c.url.pathname === '/revoke')!
    expect(new URLSearchParams(revoke.body).get('token')).toBe(TOKEN)
    expect((await account(s)).signedIn).toBe(false)
    expect((await list(s)).status).toBe(401)
  })

  it("refuses other sites' pages", async () => {
    const s = setup()
    await s.signIn()
    const res = await s.postJson(
      '/api/v1/unsub/subscriptions',
      {},
      { Origin: 'https://evil.example' },
    )
    expect(res.status).toBe(403)
    expect(s.google.calls.filter((c) => c.url.pathname.endsWith('/subscriptions'))).toHaveLength(0)
  })

  it('logs no ids, tokens, codes or cookies', async () => {
    const s = setup()
    await s.signIn()
    await list(s)
    await unsub(s, channelId(1))
    s.google.deleteStatus = 403
    s.google.deleteReason = 'forbidden'
    await unsub(s, channelId(2))
    const all = s.logs.join('\n')
    expect(s.logs.length).toBeGreaterThan(4)
    for (const secret of [
      TOKEN,
      'test-code',
      'test-secret',
      channelId(1),
      channelId(900),
      s.jar.get('subsift_session')!,
    ]) {
      expect(all).not.toContain(secret)
    }
    expect(all).not.toContain('state=')
  })
})

describe('fake mode', () => {
  it('signs in without Google and subscribes to the sample Takeout channels', async () => {
    const { config } = loadConfig({ YT_FAKE: '1' })
    const app = createApp({
      config: config.app,
      store: openStore(':memory:'),
      fetch: fakeYouTube(() => NOW),
      now: () => NOW,
      socketAddress: () => '127.0.0.1',
    })
    const start = await app.request('/api/v1/auth/start', { headers: { Host: 'localhost:5470' } })
    const to = start.headers.get('location')!
    expect(to).toMatch(/^\/api\/v1\/auth\/callback\?/)
    const cookie = start.headers.getSetCookie()[0].split(';')[0]
    const back = await app.request(to, { headers: { Cookie: cookie, Host: 'localhost:5470' } })
    expect(back.headers.get('location')).toBe('/?signin=ok#result')
    const session = back.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .find((c) => c.startsWith('subsift_session='))!
    const res = await app.request('/api/v1/unsub/subscriptions', {
      method: 'POST',
      headers: { Cookie: session, Host: 'localhost:5470' },
    })
    const { channelIds } = (await res.json()) as { channelIds: string[] }
    expect(channelIds.length).toBeGreaterThan(10)
    const del = await app.request('/api/v1/unsub/delete', {
      method: 'POST',
      headers: { Cookie: session, Host: 'localhost:5470', 'Content-Type': 'application/json' },
      body: JSON.stringify({ channelId: channelIds[0] }),
    })
    expect(await del.json()).toMatchObject({ result: 'done' })
  })
})
