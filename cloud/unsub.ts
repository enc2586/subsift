// Bulk unsubscribe through the server. Google sign-in is a code flow (google-auth.ts): the access
// token lives only in this process's memory, and the browser gets an HttpOnly session cookie. Every
// YouTube call of the flow goes through here, so the server can hold each account to its daily
// share and count what the project spends. Channel ids, subscription lists and tokens are never
// logged or written to disk; the per-account count is keyed by an HMAC of the account's channel.
import { createHmac } from 'node:crypto'
import type { Context, Env, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import {
  CHANNEL_ID_RE,
  CLOUD_API_VERSION,
  CLOUD_PATHS,
  DELETE_COST,
  SIGN_IN_PARAM,
} from '../src/lib/cloud-api.ts'
import type {
  MyChannel,
  SignInResult,
  SubscriptionsResponse,
  UnsubAccount,
  UnsubErrorCode,
  UnsubscribeResponse,
} from '../src/lib/cloud-api.ts'
import { pacificDay } from './channel-cache.ts'
import type { AppConfig } from './config.ts'
import { AuthFailure, consentUrl, exchangeCode, randomToken, revokeToken } from './google-auth.ts'
import type { Store } from './store.ts'
import {
  classifyError,
  deleteSubscription,
  fetchMyChannel,
  fetchMySubscriptions,
  YtError,
} from './youtube.ts'
import type { FetchFn } from './youtube.ts'

const STATE_COOKIE = 'subsift_signin'
const SESSION_COOKIE = 'subsift_session'
/** Time to finish Google's consent page. */
const STATE_TTL_MS = 10 * 60_000
const MAX_STATES = 20_000
const MAX_SESSIONS = 5000
/** subscriptions.list runs per sign-in (each costs a unit per 50 subscriptions). */
const MAX_LISTS = 5
const TIMEOUT_MS = 10_000

interface Session {
  token: string
  expiresAt: number
  /** Opaque key of the account for the daily count. */
  account: string
  channel: MyChannel | null
  /** channelId → subscriptionId, after the list call. */
  subs: Map<string, string> | null
  lists: number
}

export interface UnsubDeps {
  config: AppConfig
  store: Store
  fetch: FetchFn
  now: () => number
  log: (line: string) => void
  /** Units of the project's quota left today (lookups and unsubscribe together). */
  unitsLeft: () => number
  /** This server's origin as the browser sees it (redirect URI, cookie flags). */
  serverOrigin: (c: Context) => string
  /** Per-client request limit; 0 = allowed, else seconds to wait. */
  throttle: (c: Context) => number
  /** Refuses POSTs from other sites' pages. */
  sameOrigin: (c: Context, next: () => Promise<void>) => Promise<Response | void>
}

const isLocal = (origin: string) =>
  /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin)

/**
 * Where the browser lands after sign-in: the app's result screen, told how it went. The app is on
 * this server, or on APP_ORIGIN (a fixed setting, so this never sends anyone elsewhere).
 */
const backToApp = (appOrigin: string) => (result: SignInResult) =>
  `${appOrigin}/?${SIGN_IN_PARAM}=${result}#result`

/** Our own estimate says the project's quota is gone (YouTube was not asked). */
class OutOfQuota extends Error {}

export function mountUnsub<E extends Env>(app: Hono<E>, d: UnsubDeps): void {
  const { config, store, now } = d
  const ytFetch: FetchFn = (input, init) =>
    d.fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) })
  const backTo = backToApp(config.appOrigin)
  const states = new Map<string, { verifier: string; at: number }>()
  const sessions = new Map<string, Session>()
  const accountKey = (channelId: string) =>
    createHmac('sha256', store.secret('unsub-account')).update(channelId).digest('base64url')

  const day = () => pacificDay(now())
  const prune = () => {
    const t = now()
    for (const [k, s] of states) if (t - s.at >= STATE_TTL_MS) states.delete(k)
    for (const [k, s] of sessions) if (s.expiresAt <= t) sessions.delete(k)
  }
  const cookieOpts = (c: Context, maxAgeSec: number) => {
    const origin = d.serverOrigin(c)
    return {
      path: '/api/v1/',
      httpOnly: true,
      secure: origin.startsWith('https:') || isLocal(origin),
      sameSite: 'Lax' as const,
      maxAge: Math.max(0, Math.floor(maxAgeSec)),
    }
  }
  const redirectUri = (c: Context) => `${d.serverOrigin(c)}/${CLOUD_PATHS.signInCallback}`
  const leftToday = (s: Session) =>
    Math.max(0, config.unsubPerDay - store.accountDeletes(day(), s.account))

  const fail = (
    c: Context,
    status: 400 | 401 | 403 | 409 | 429 | 502 | 503,
    error: UnsubErrorCode,
    reason?: string,
  ) => c.json({ version: CLOUD_API_VERSION, error, ...(reason ? { reason } : {}) }, status)

  function session(c: Context): [string, Session] | null {
    const id = getCookie(c, SESSION_COOKIE)
    const s = id ? sessions.get(id) : undefined
    if (!id || !s) return null
    if (s.expiresAt <= now()) {
      sessions.delete(id)
      return null
    }
    return [id, s]
  }

  function end(id: string) {
    const s = sessions.get(id)
    sessions.delete(id)
    if (s) void revokeToken(s.token, d.fetch)
  }

  /** A YouTube failure as the app's error; `id` is dropped when Google no longer takes its token. */
  function youtubeFailure(c: Context, e: YtError, id: string) {
    d.log(`youtube error: unsub (${e.status} ${e.reason})`)
    const kind = classifyError(e)
    if (kind === 'quota') {
      store.markOut(day())
      return fail(c, 503, 'quota')
    }
    if (e.status === 401) {
      end(id)
      deleteCookie(c, SESSION_COOKIE, { path: '/api/v1/' })
      return fail(c, 401, 'auth')
    }
    if (
      e.status === 429 ||
      e.reason === 'rateLimitExceeded' ||
      e.reason === 'userRateLimitExceeded'
    ) {
      return fail(c, 429, 'rate_limited')
    }
    if (kind === 'network' || e.status >= 500) return fail(c, 502, 'backend')
    return fail(c, 403, 'forbidden', e.reason)
  }

  const enabled = !!config.oauthClientId && !!config.oauthClientSecret
  const small = bodyLimit({
    maxSize: 1024,
    onError: (c) => c.json({ version: CLOUD_API_VERSION, error: 'bad_request' }, 413),
  })

  app.get(`/${CLOUD_PATHS.signIn}`, (c) => {
    if (!enabled) return c.redirect(backTo('failed'))
    if (d.throttle(c)) return c.redirect(backTo('failed'))
    prune()
    if (states.size >= MAX_STATES) return c.redirect(backTo('failed'))
    const state = randomToken()
    const verifier = randomToken()
    states.set(state, { verifier, at: now() })
    setCookie(c, STATE_COOKIE, state, cookieOpts(c, STATE_TTL_MS / 1000))
    if (config.fake) {
      // Made-up data: no Google page, straight back as if the user had agreed.
      return c.redirect(
        `/${CLOUD_PATHS.signInCallback}?${new URLSearchParams({ state, code: 'fake' })}`,
      )
    }
    return c.redirect(
      consentUrl({ clientId: config.oauthClientId, redirectUri: redirectUri(c), state, verifier }),
    )
  })

  app.get(`/${CLOUD_PATHS.signInCallback}`, async (c) => {
    const state = c.req.query('state') ?? ''
    const cookie = getCookie(c, STATE_COOKIE)
    deleteCookie(c, STATE_COOKIE, { path: '/api/v1/' })
    const pending = states.get(state)
    states.delete(state)
    // The state must be the one this browser started with, or another site started the sign-in.
    if (!enabled || !pending || !cookie || cookie !== state || now() - pending.at >= STATE_TTL_MS) {
      return c.redirect(backTo('failed'))
    }
    const error = c.req.query('error')
    if (error) return c.redirect(backTo(error === 'access_denied' ? 'denied' : 'failed'))
    const code = c.req.query('code')
    if (!code) return c.redirect(backTo('failed'))

    let token
    try {
      token = await exchangeCode(
        {
          code,
          verifier: pending.verifier,
          clientId: config.oauthClientId,
          clientSecret: config.oauthClientSecret,
          redirectUri: redirectUri(c),
          now: now(),
        },
        d.fetch,
      )
    } catch (e) {
      d.log(`sign-in failed: ${e instanceof AuthFailure ? e.reason : 'error'}`)
      return c.redirect(backTo('failed'))
    }
    if (!token.hasScope) {
      void revokeToken(token.accessToken, d.fetch)
      return c.redirect(backTo('scope'))
    }

    // The account's channel: shown to the user, and the key of its daily count.
    let channel: MyChannel | null
    store.addUnsubUnits(day(), 1)
    try {
      channel = await fetchMyChannel(token.accessToken, ytFetch)
    } catch (e) {
      if (e instanceof YtError) d.log(`youtube error: sign-in (${e.status} ${e.reason})`)
      if (e instanceof YtError && classifyError(e) === 'quota') store.markOut(day())
      void revokeToken(token.accessToken, d.fetch)
      return c.redirect(backTo('failed'))
    }

    prune()
    const old = getCookie(c, SESSION_COOKIE)
    if (old) end(old)
    if (sessions.size >= MAX_SESSIONS) {
      void revokeToken(token.accessToken, d.fetch)
      return c.redirect(backTo('failed'))
    }
    const id = randomToken()
    sessions.set(id, {
      token: token.accessToken,
      expiresAt: token.expiresAt,
      // An account without a channel has no subscriptions; its count lasts as long as the session.
      account: channel ? accountKey(channel.id) : `session:${id}`,
      channel,
      subs: null,
      lists: 0,
    })
    setCookie(c, SESSION_COOKIE, id, cookieOpts(c, (token.expiresAt - now()) / 1000))
    return c.redirect(backTo('ok'))
  })

  app.post(`/${CLOUD_PATHS.signOut}`, d.sameOrigin, small, (c) => {
    const s = session(c)
    if (s) end(s[0])
    deleteCookie(c, SESSION_COOKIE, { path: '/api/v1/' })
    return c.json({ ok: true })
  })

  app.get(`/${CLOUD_PATHS.account}`, (c) => {
    const s = session(c)
    const base = { version: CLOUD_API_VERSION, perDay: config.unsubPerDay } as const
    const body: UnsubAccount = s
      ? {
          ...base,
          signedIn: true,
          channel: s[1].channel,
          expiresAt: s[1].expiresAt,
          leftToday: leftToday(s[1]),
        }
      : { ...base, signedIn: false }
    return c.json(body)
  })

  app.post(`/${CLOUD_PATHS.subscriptions}`, d.sameOrigin, small, async (c) => {
    const wait = d.throttle(c)
    if (wait) {
      c.header('Retry-After', String(wait))
      return fail(c, 429, 'rate_limited')
    }
    const s = session(c)
    if (!s) return fail(c, 401, 'auth')
    const [id, sess] = s
    if (sess.lists >= MAX_LISTS) return fail(c, 429, 'rate_limited')
    sess.lists++
    try {
      const subs = await fetchMySubscriptions(sess.token, ytFetch, () => {
        if (d.unitsLeft() < 1) throw new OutOfQuota()
        store.addUnsubUnits(day(), 1)
      })
      sess.subs = subs
      const body: SubscriptionsResponse = {
        version: CLOUD_API_VERSION,
        channelIds: [...subs.keys()],
      }
      return c.json(body)
    } catch (e) {
      if (e instanceof OutOfQuota) return fail(c, 503, 'quota')
      if (e instanceof YtError) return youtubeFailure(c, e, id)
      throw e
    }
  })

  app.post(`/${CLOUD_PATHS.unsubscribe}`, d.sameOrigin, small, async (c) => {
    const body = (await c.req.json().catch(() => null)) as { channelId?: unknown } | null
    const channelId = body?.channelId
    if (typeof channelId !== 'string' || !CHANNEL_ID_RE.test(channelId)) {
      return fail(c, 400, 'bad_request')
    }
    const s = session(c)
    if (!s) return fail(c, 401, 'auth')
    const [id, sess] = s
    if (!sess.subs) return fail(c, 409, 'not_listed')
    const answer = (result: UnsubscribeResponse['result']) =>
      c.json({
        version: CLOUD_API_VERSION,
        result,
        leftToday: leftToday(sess),
      } satisfies UnsubscribeResponse)

    const subscriptionId = sess.subs.get(channelId)
    if (!subscriptionId) return answer('not_subscribed')
    if (leftToday(sess) <= 0) return fail(c, 429, 'account_limit')
    if (d.unitsLeft() < DELETE_COST) return fail(c, 503, 'quota')

    // Counted before the call so two requests at once cannot both take the last one.
    const today = day()
    store.addAccountDeletes(today, sess.account, 1)
    store.addUnsubUnits(today, DELETE_COST)
    try {
      await deleteSubscription(sess.token, subscriptionId, ytFetch)
      sess.subs.delete(channelId)
      return answer('done')
    } catch (e) {
      if (!(e instanceof YtError)) throw e
      // Calls that never reached YouTube, or that it refused for quota, cost nothing.
      if (classifyError(e) === 'network' || classifyError(e) === 'quota') {
        store.addAccountDeletes(today, sess.account, -1)
        store.addUnsubUnits(today, -DELETE_COST)
      }
      if (e.status === 404) {
        sess.subs.delete(channelId)
        return answer('not_subscribed')
      }
      return youtubeFailure(c, e, id)
    }
  })
}
