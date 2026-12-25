// The hosted server: the built app, the public-data API (src/lib/cloud-api.ts), bulk unsubscribe
// (unsub.ts) and, on its own host, the ad frame. Request bodies, ids and client addresses are
// never logged or stored.
import { getConnInfo } from '@hono/node-server/conninfo'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { HSTS_VALUE, securityHeaders as appSecurityHeaders } from '../build/security-headers.ts'
import {
  CHANNEL_ID_RE,
  CLOUD_API_VERSION,
  CLOUD_PATHS,
  MAX_CHANNEL_IDS,
  MAX_VIDEO_IDS,
  VIDEO_ID_RE,
} from '../src/lib/cloud-api.ts'
import type {
  AdPlacement,
  ChannelsResponse,
  CloudConfig,
  CloudErrorCode,
  QuotaStatus,
  VideosResponse,
} from '../src/lib/cloud-api.ts'
import { pacificDay } from './channel-cache.ts'
import type { FetchFn } from './youtube.ts'
import { adFrameCsp, adFrameHtml } from './ads.ts'
import type { AppConfig } from './config.ts'
import type { Discord } from './discord.ts'
import { createClientLimits } from './limits.ts'
import { createLookup } from './lookup.ts'
import type { Spend } from './lookup.ts'
import { serveStatic } from './static.ts'
import type { Store } from './store.ts'
import { mountTesters } from './testers.ts'
import { mountUnsub } from './unsub.ts'

const MAX_BODY_BYTES = 16 * 1024

/** What the app on APP_ORIGIN uses: GET and POST, with a JSON body. */
export const CORS_METHODS = 'GET, POST'
export const CORS_HEADERS = 'Content-Type'
/** Chrome caps a cached preflight at 2 hours. */
export const CORS_MAX_AGE_S = 7200

export interface AppDeps {
  config: AppConfig
  store: Store
  fetch?: FetchFn
  now?: () => number
  /** The connection's peer address (tests replace it). */
  socketAddress?: (c: Context) => string | undefined
  log?: (line: string) => void
  /** The operator's Discord channel, for test-user requests; none when left out. */
  discord?: Discord
}

type Env = { Variables: { idCount: number } }

function peerAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address
  } catch {
    return undefined // no socket (app.request)
  }
}

const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

/** Host header, lower case, without a default port. */
function requestHost(c: Context): string {
  const host = c.req.header('host') ?? new URL(c.req.url).host
  return host.toLowerCase().replace(/:(80|443)$/, '')
}

/**
 * Browsers send Origin with every POST; a different site's page must not use this API. Allowed:
 * this server's own origin (scheme and host), PUBLIC_ORIGIN, and APP_ORIGIN (the app hosted
 * elsewhere).
 */
function originAllowed(
  origin: string | undefined,
  host: string,
  protocol: 'http:' | 'https:',
  allowed: string[],
): boolean {
  if (origin === undefined) return true
  if (allowed.some((o) => o && origin === o)) return true
  try {
    const u = new URL(origin)
    return u.protocol === protocol && u.host.toLowerCase() === host
  } catch {
    return false // "null" (sandboxed frames, files) and garbage
  }
}

async function readIds(c: Context): Promise<string[] | null> {
  try {
    const body = (await c.req.json()) as { ids?: unknown } | null
    const ids = body?.ids
    return Array.isArray(ids) && ids.every((x) => typeof x === 'string') ? ids : null
  } catch {
    return null
  }
}

export function createApp(deps: AppDeps): Hono<Env> {
  const { config, store } = deps
  const now = deps.now ?? Date.now
  const log = deps.log ?? (() => {})
  const socketAddress = deps.socketAddress ?? peerAddress
  const ads = config.ads
  const adHost = ads.enabled ? new URL(ads.frameOrigin).host : ''
  /** The page that embeds the ad frame: the app. */
  const embedder = config.appOrigin || config.publicOrigin
  const enrichment = !!config.apiKey

  const limits = createClientLimits({
    ratePerMinute: config.ratePerMinute,
    dailyUnits: config.clientDailyUnits,
    now,
  })
  const lookup = createLookup({
    store,
    apiKey: config.apiKey,
    dailyQuota: config.dailyQuota,
    fetch: deps.fetch ?? fetch,
    now,
    warn: log,
  })

  const clientIp = (c: Context): string => {
    if (config.trustProxy === 'cloudflare') {
      // Cloudflare sets it at its edge and replaces whatever the client sent.
      const ip = c.req.header('cf-connecting-ip')?.trim()
      if (ip) return ip
    } else if (config.trustProxy === 'forwarded') {
      const fly = config.onFly ? c.req.header('fly-client-ip') : undefined
      // The last entry is the one our proxy added; earlier ones are whatever the client sent.
      const forwarded = c.req.header('x-forwarded-for')?.split(',').pop()?.trim()
      const ip = fly?.trim() || forwarded
      if (ip) return ip
    }
    return socketAddress(c) ?? 'unknown'
  }

  const spendFor =
    (client: string): Spend =>
    () => {
      const day = pacificDay(now())
      const units = store.units(day)
      const unsub = store.unsubUnits(day)
      // Lookups have their own share, and stop too once the project as a whole is spent.
      if (units >= config.dailyQuota || unsub.out) return 'quota'
      if (units + unsub.units >= config.projectQuota) return 'quota'
      if (!limits.canSpend(client)) return 'rate_limited'
      store.addUnits(day, 1)
      limits.spend(client)
      return null
    }

  const app = new Hono<Env>()
  const hsts: Record<string, string> = config.hsts
    ? { 'Strict-Transport-Security': HSTS_VALUE }
    : {}

  app.use(compress())

  // The ad origin serves the frame and nothing else.
  app.use(async (c, next) => {
    if (!adHost || requestHost(c) !== adHost) return next()
    const placement = c.req.query('slot') ?? ''
    const known = c.req.path === '/frame' && Object.hasOwn(ads.slots, placement)
    if (!known || (c.req.method !== 'GET' && c.req.method !== 'HEAD')) {
      return c.text('Not found', 404, { ...hsts, 'X-Content-Type-Options': 'nosniff' })
    }
    return c.html(adFrameHtml(ads, placement as AdPlacement, embedder), 200, {
      ...hsts,
      'Content-Security-Policy': adFrameCsp(ads.provider as 'adsense' | 'adfit', embedder),
      // Ad networks check which site the frame is on.
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
    })
  })

  // The same headers the build writes to dist/_headers for Cloudflare Pages.
  const securityHeaders = appSecurityHeaders({
    adFrameOrigin: ads.enabled ? ads.frameOrigin : '',
    hsts: config.hsts,
  })
  app.use(async (c, next) => {
    await next()
    for (const [name, value] of Object.entries(securityHeaders)) c.res.headers.set(name, value)
  })

  // One line per API request. Health checks are left out: they would bury everything else.
  const logged = new Set<string>(
    [
      CLOUD_PATHS.config,
      CLOUD_PATHS.channels,
      CLOUD_PATHS.videos,
      CLOUD_PATHS.quota,
      CLOUD_PATHS.signIn,
      CLOUD_PATHS.signInCallback,
      CLOUD_PATHS.signOut,
      CLOUD_PATHS.account,
      CLOUD_PATHS.subscriptions,
      CLOUD_PATHS.unsubscribe,
      CLOUD_PATHS.testers,
    ].map((p) => `/${p}`),
  )
  app.use('/api/*', async (c, next) => {
    const start = performance.now()
    await next()
    c.res.headers.set('Cache-Control', 'no-store')
    if (c.req.path === `/${CLOUD_PATHS.health}`) return
    // Unknown paths are not echoed: they could carry anything.
    const path = logged.has(c.req.path) ? c.req.path : '/api/*'
    const ms = Math.round(performance.now() - start)
    log(`${c.req.method} ${path} ${c.res.status} ${ms}ms ids=${c.get('idCount') ?? 0}`)
  })

  // The app on another origin (APP_ORIGIN, e.g. Cloudflare Pages) reads the API with CORS and its
  // cookie. That one origin, exactly; others get no CORS headers, so their pages can send simple
  // requests but not read the answers (and POSTs are refused by sameOrigin below). Error answers
  // (4xx, 429, 500 via onError) get the headers too, so the app can tell them apart.
  if (config.appOrigin) {
    const allowed = config.appOrigin
    app.use('/api/*', async (c, next) => {
      const fromApp = c.req.header('origin') === allowed
      if (fromApp && c.req.method === 'OPTIONS' && c.req.header('access-control-request-method')) {
        return c.body(null, 204, {
          'Access-Control-Allow-Origin': allowed,
          'Access-Control-Allow-Credentials': 'true',
          'Access-Control-Allow-Methods': CORS_METHODS,
          'Access-Control-Allow-Headers': CORS_HEADERS,
          'Access-Control-Max-Age': String(CORS_MAX_AGE_S),
          Vary: 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
        })
      }
      await next()
      c.res.headers.append('Vary', 'Origin')
      if (!fromApp) return
      c.res.headers.set('Access-Control-Allow-Origin', allowed)
      c.res.headers.set('Access-Control-Allow-Credentials', 'true')
      // The app waits out a 429 for as long as the server says.
      c.res.headers.set('Access-Control-Expose-Headers', 'Retry-After')
    })
  }

  app.get(`/${CLOUD_PATHS.health}`, (c) => c.json({ ok: true }))
  const bulkUnsubscribe = !!config.oauthClientId && !!config.oauthClientSecret
  app.get(`/${CLOUD_PATHS.config}`, (c) => {
    const body: CloudConfig = {
      version: CLOUD_API_VERSION,
      enrichment,
      bulkUnsubscribe,
      ...(bulkUnsubscribe && config.oauthTesting ? { oauthTesting: true } : {}),
      ads,
      ...(config.supportUrl ? { supportUrl: config.supportUrl } : {}),
    }
    return c.json(body)
  })

  const limit = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json({ error: 'too_large' }, 413),
  })

  const requestProtocol = (c: Context, host: string): 'http:' | 'https:' => {
    if (config.hsts) return 'https:'
    if (config.publicOrigin) {
      const pub = new URL(config.publicOrigin)
      if (pub.host.toLowerCase() === host) return pub.protocol as 'http:' | 'https:'
    }
    if (new URL(c.req.url).protocol === 'https:') return 'https:'
    return LOCAL_HOST_RE.test(host) ? 'http:' : 'https:'
  }

  const sameOrigin = async (c: Context, next: () => Promise<void>) => {
    const origin = c.req.header('origin')
    const host = requestHost(c)
    if (
      !originAllowed(origin, host, requestProtocol(c, host), [
        config.publicOrigin,
        config.appOrigin,
      ])
    ) {
      return c.json({ error: 'forbidden_origin' }, 403)
    }
    return next()
  }

  /**
   * What bulk unsubscribe may still spend today: its own share minus what it spent, and never
   * more than the project has left after lookups.
   */
  const unitsLeft = (): number => {
    const day = pacificDay(now())
    const unsub = store.unsubUnits(day)
    if (unsub.out) return 0
    const project = config.projectQuota - store.units(day) - unsub.units
    return Math.max(0, Math.min(project, config.unsubDailyUnits - unsub.units))
  }

  app.get(`/${CLOUD_PATHS.quota}`, (c) => {
    const body: QuotaStatus = {
      version: CLOUD_API_VERSION,
      unitsLeft: unitsLeft(),
      dailyUnits: config.projectQuota,
    }
    return c.json(body)
  })

  /** This server's origin as the browser sees it (where the API and sign-in live). */
  const serverOrigin = (c: Context): string => {
    if (config.publicOrigin) return config.publicOrigin
    const host = requestHost(c)
    return `${LOCAL_HOST_RE.test(host) ? 'http' : 'https'}://${host}`
  }

  mountUnsub(app, {
    config,
    store,
    fetch: deps.fetch ?? fetch,
    now,
    log,
    unitsLeft,
    serverOrigin,
    throttle: (c) => limits.request(limits.key(clientIp(c))),
    sameOrigin,
  })

  // Fake mode (YT_FAKE=1) without a webhook takes requests and posts them nowhere.
  const discord: Discord | undefined =
    config.discordWebhook && deps.discord
      ? deps.discord
      : config.fake
        ? async () => true
        : undefined
  if (bulkUnsubscribe && config.oauthTesting && config.testerPasscode && discord) {
    mountTesters(app, {
      passcode: config.testerPasscode,
      projectId: config.gcpProjectId,
      discord,
      now,
      client: (c) => limits.key(clientIp(c)),
      throttle: (client) => limits.request(client),
      sameOrigin,
      bodyLimit: limit,
    })
  }

  /** The checks both lookups share; `run` gets the valid, distinct ids. */
  function lookupRoute<R extends { pending: string[]; error?: CloudErrorCode }>(
    path: string,
    max: number,
    pattern: RegExp,
    empty: () => R,
    run: (ids: string[], spend: Spend) => Promise<R>,
  ) {
    app.post(`/${path}`, sameOrigin, limit, async (c) => {
      const client = limits.key(clientIp(c))
      const wait = limits.request(client)
      const raw = await readIds(c)
      const ids = raw ? [...new Set(raw.filter((id) => pattern.test(id)))] : []
      c.set('idCount', raw?.length ?? 0)
      const refuse = (error: CloudErrorCode) => ({ ...empty(), pending: ids, error })
      if (wait) {
        c.header('Retry-After', String(wait))
        return c.json(refuse('rate_limited'), 429)
      }
      if (!raw) return c.json({ error: 'bad_request' }, 400)
      if (raw.length > max) return c.json({ error: 'too_many_ids' }, 400)
      if (!enrichment && ids.length) return c.json(refuse('unavailable'))
      return c.json(await run(ids, spendFor(client)))
    })
  }

  lookupRoute<ChannelsResponse>(
    CLOUD_PATHS.channels,
    MAX_CHANNEL_IDS,
    CHANNEL_ID_RE,
    () => ({ version: CLOUD_API_VERSION, channels: {}, pending: [] }),
    async (ids, spend) => ({
      version: CLOUD_API_VERSION,
      ...(await lookup.channels(ids, spend)),
    }),
  )
  lookupRoute<VideosResponse>(
    CLOUD_PATHS.videos,
    MAX_VIDEO_IDS,
    VIDEO_ID_RE,
    () => ({ version: CLOUD_API_VERSION, durations: {}, pending: [] }),
    async (ids, spend) => ({
      version: CLOUD_API_VERSION,
      ...(await lookup.videos(ids, spend)),
    }),
  )

  app.all('/api', (c) => c.json({ error: 'not_found' }, 404))
  app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404))

  // The app lives on APP_ORIGIN; this host is the API only. Its root points people there, and it
  // does not serve a second copy of the app (another origin with its own IndexedDB).
  if (config.appOrigin) {
    const home = `${config.appOrigin}/`
    app.get('/', (c) => c.redirect(home))
    app.all('*', (c) => c.text('Not found', 404))
  }

  app.all('*', (c) =>
    serveStatic(c.req.method, new URL(c.req.url).pathname, {
      distDir: config.distDir,
      adFrameOrigin: ads.enabled ? ads.frameOrigin : '',
    }),
  )

  app.onError((err, c) => {
    // The name only: a message could quote request data.
    log(`error: ${err.name}`)
    return c.json({ error: 'server_error' }, 500, securityHeaders)
  })

  return app
}
