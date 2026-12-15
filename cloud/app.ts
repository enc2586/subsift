// The hosted server: the built app, the public-data API (src/lib/cloud-api.ts) and, on its own
// host, the ad frame. Request bodies, ids and client addresses are never logged or stored.
import { getConnInfo } from '@hono/node-server/conninfo'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { cspHeader } from '../build/csp.ts'
import {
  CHANNEL_ID_RE,
  CLOUD_API_VERSION,
  CLOUD_PATHS,
  MAX_CHANNEL_IDS,
  MAX_QUOTA_REPORT,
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
import { createClientLimits } from './limits.ts'
import { createLookup } from './lookup.ts'
import type { Spend } from './lookup.ts'
import { serveStatic } from './static.ts'
import type { Store } from './store.ts'

const MAX_BODY_BYTES = 16 * 1024

export interface AppDeps {
  config: AppConfig
  store: Store
  fetch?: FetchFn
  now?: () => number
  /** The connection's peer address (tests replace it). */
  socketAddress?: (c: Context) => string | undefined
  log?: (line: string) => void
}

type Env = { Variables: { idCount: number } }

function peerAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address
  } catch {
    return undefined // no socket (app.request)
  }
}

/** Host header, lower case, without a default port. */
function requestHost(c: Context): string {
  const host = c.req.header('host') ?? new URL(c.req.url).host
  return host.toLowerCase().replace(/:(80|443)$/, '')
}

/** Browsers send Origin with every POST; a different site's page must not use this API. */
function originAllowed(origin: string | undefined, host: string, publicOrigin: string): boolean {
  if (origin === undefined) return true
  if (publicOrigin && origin === publicOrigin) return true
  try {
    return new URL(origin).host.toLowerCase() === host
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
    if (config.trustProxy) {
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
      if (store.units(day) >= config.dailyQuota) return 'quota'
      if (!limits.canSpend(client)) return 'rate_limited'
      store.addUnits(day, 1)
      limits.spend(client)
      return null
    }

  const app = new Hono<Env>()
  const hsts: Record<string, string> = config.hsts
    ? { 'Strict-Transport-Security': 'max-age=31536000' }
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
    return c.html(adFrameHtml(ads, placement as AdPlacement, config.publicOrigin), 200, {
      ...hsts,
      'Content-Security-Policy': adFrameCsp(
        ads.provider as 'adsense' | 'adfit',
        config.publicOrigin,
      ),
      // Ad networks check which site the frame is on.
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
    })
  })

  const securityHeaders: Record<string, string> = {
    'Content-Security-Policy': cspHeader({ adFrameOrigin: ads.enabled ? ads.frameOrigin : '' }),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    // Google sign-in opens a popup that talks back to the page.
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    ...hsts,
  }
  app.use(async (c, next) => {
    await next()
    for (const [name, value] of Object.entries(securityHeaders)) c.res.headers.set(name, value)
  })

  // One line per API request. Health checks are left out: they would bury everything else.
  const logged = new Set<string>(
    [CLOUD_PATHS.config, CLOUD_PATHS.channels, CLOUD_PATHS.videos, CLOUD_PATHS.quota].map(
      (p) => `/${p}`,
    ),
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

  app.get(`/${CLOUD_PATHS.health}`, (c) => c.json({ ok: true }))
  app.get(`/${CLOUD_PATHS.config}`, (c) => {
    const body: CloudConfig = {
      version: CLOUD_API_VERSION,
      enrichment,
      oauthClientId: config.oauthClientId,
      ads,
      ...(config.supportUrl ? { supportUrl: config.supportUrl } : {}),
    }
    return c.json(body)
  })

  const limit = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json({ error: 'too_large' }, 413),
  })

  const sameOrigin = async (c: Context, next: () => Promise<void>) => {
    const origin = c.req.header('origin')
    if (!originAllowed(origin, requestHost(c), config.publicOrigin)) {
      return c.json({ error: 'forbidden_origin' }, 403)
    }
    return next()
  }

  /** The project's quota minus what lookups spent and what unsubscribe runs reported. */
  const quotaStatus = (): QuotaStatus => {
    const day = pacificDay(now())
    const unsub = store.unsubUnits(day)
    const left = config.projectQuota - store.units(day) - unsub.units
    return {
      version: CLOUD_API_VERSION,
      unitsLeft: unsub.out ? 0 : Math.max(0, left),
      dailyUnits: config.projectQuota,
    }
  }

  app.get(`/${CLOUD_PATHS.quota}`, (c) => c.json(quotaStatus()))
  // Reports only move an estimate the app shows; they never gate a lookup or a run.
  app.post(`/${CLOUD_PATHS.quota}`, sameOrigin, limit, async (c) => {
    const wait = limits.request(limits.key(clientIp(c)))
    if (wait) {
      c.header('Retry-After', String(wait))
      return c.json({ error: 'rate_limited' }, 429)
    }
    const body = (await c.req.json().catch(() => null)) as {
      units?: unknown
      exhausted?: unknown
    } | null
    const units = body?.units
    if (
      typeof units !== 'number' ||
      !Number.isSafeInteger(units) ||
      units < 0 ||
      units > MAX_QUOTA_REPORT
    ) {
      return c.json({ error: 'bad_request' }, 400)
    }
    const day = pacificDay(now())
    if (units > 0) store.addUnsubUnits(day, units)
    if (body?.exhausted === true) store.markOut(day)
    return c.json(quotaStatus())
  })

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
