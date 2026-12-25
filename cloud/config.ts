// Environment → configuration. Bad optional settings never stop the server: they are reported as
// warnings and the feature is turned off. With NODE_ENV=production a few settings are checked
// harder (productionChecks): made-up data is refused, and bulk unsubscribe needs an https
// PUBLIC_ORIGIN.
//
// A new environment variable gets a row in the table test tests/cloud/config.test.ts.
import path from 'node:path'
import { discordWebhook } from './discord.ts'
import { ADS_OFF, DELETE_COST } from '../src/lib/cloud-api.ts'
import type { AdPlacement, AdSlotConfig, AdsConfig } from '../src/lib/cloud-api.ts'

export interface AppConfig {
  /** YouTube Data API key. Empty = enrichment off. Never sent to the browser. */
  apiKey: string
  /**
   * OAuth web client for bulk unsubscribe (server-side code flow). Both empty = the feature is
   * hidden. Never sent to the browser except the id inside Google's consent URL.
   */
  oauthClientId: string
  oauthClientSecret: string
  /**
   * The OAuth consent screen is in Google's "Testing" status (OAUTH_TESTING=1): only Google
   * accounts the operator added as test users can sign in, so the app asks to be registered first.
   */
  oauthTesting: boolean
  /**
   * With oauthTesting: the code test-user requests must carry (TESTER_PASSCODE), handed out by
   * the operator with the link. Empty = requests are off. A secret.
   */
  testerPasscode: string
  /**
   * With oauthTesting: the Discord webhook test-user requests go to (DISCORD_WEBHOOK_URL), with a
   * prompt for adding the email in Google Cloud. Empty = requests are off. A secret.
   */
  discordWebhook: string
  /** With oauthTesting: the Google Cloud project the prompt names (GCP_PROJECT_ID); may be empty. */
  gcpProjectId: string
  /** Channels one Google account may unsubscribe per Pacific day. */
  unsubPerDay: number
  /**
   * Quota units bulk unsubscribe (sign-in, listing, deletes, every account together) may spend
   * per Pacific day (UNSUB_DAILY_UNITS, default PROJECT_QUOTA − DAILY_QUOTA).
   */
  unsubDailyUnits: number
  /** Made-up YouTube and Google sign-in (YT_FAKE=1): sign-in skips Google's page. */
  fake: boolean
  /** https: tip/support page shown in the app; empty = none. */
  supportUrl: string
  /** Quota units lookups (the whole server) may spend per Pacific day. */
  dailyQuota: number
  /**
   * The YouTube project's whole daily quota (lookups and bulk unsubscribe together). Lookups stop
   * once both together reach it.
   */
  projectQuota: number
  /** Quota units one client may spend per Pacific day. */
  clientDailyUnits: number
  /** API POSTs one client may make per minute (also the burst size). */
  ratePerMinute: number
  /**
   * Where the client address comes from (TRUST_PROXY):
   * - 'off' (0, default): the connection's peer.
   * - 'forwarded' (1): the last X-Forwarded-For entry (Fly-Client-IP on Fly.io), behind exactly
   *   one reverse proxy that appends it.
   * - 'cloudflare': CF-Connecting-IP, behind a Cloudflare Tunnel with no other way in (the
   *   server bound to 127.0.0.1, no open port). Anyone who can reach the server directly could
   *   forge it.
   */
  trustProxy: TrustProxy
  /** Fly.io sets Fly-Client-IP itself; elsewhere a client could forge it. */
  onFly: boolean
  /**
   * This server's own address as browsers reach it (PUBLIC_ORIGIN), e.g. https://subsift.example.com
   * or, when the app is hosted elsewhere, https://api.app.example.com. Sign-in's redirect URI and
   * the cookie flags come from it, and POSTs from it pass the origin check. Empty when unknown
   * (the request's Host is used).
   */
  publicOrigin: string
  /**
   * The app's origin when it is not this server (APP_ORIGIN), e.g. https://app.example.com on
   * Cloudflare Pages. The only origin that gets CORS headers, may POST, and where sign-in sends
   * the browser back. Empty = the app is served from this server; no CORS headers at all.
   */
  appOrigin: string
  hsts: boolean
  distDir: string
  ads: AdsConfig
}

/** An https: URL from the environment, or '' (with a warning when set but invalid). */
function httpsUrl(env: Env, name: string, warnings: string[]): string {
  const v = env[name]?.trim() ?? ''
  if (!v) return ''
  try {
    if (new URL(v).protocol === 'https:') return v
  } catch {
    // fall through
  }
  warnings.push(`${name} must be an https: URL; ignored`)
  return ''
}

export type TrustProxy = 'off' | 'forwarded' | 'cloudflare'

function trustProxyOf(raw: string | undefined, warnings: string[]): TrustProxy {
  const v = raw?.trim().toLowerCase() ?? ''
  if (v === '' || v === '0' || v === 'false') return 'off'
  if (flag(v)) return 'forwarded'
  if (v === 'cloudflare') return 'cloudflare'
  warnings.push('TRUST_PROXY must be 0, 1 or cloudflare; using 0')
  return 'off'
}

export interface ServerEnvConfig {
  port: number
  host: string
  dataDir: string
  /** Answer from made-up data instead of calling YouTube. */
  fake: boolean
  app: AppConfig
}

type Env = Record<string, string | undefined>

const PLACEMENTS: AdPlacement[] = ['summary', 'result', 'insights']
/** Same shape build/csp.ts accepts for frame-src. */
const HTTPS_ORIGIN_RE = /^https:\/\/[a-z0-9.-]+(:\d+)?$/i
const ADSENSE_CLIENT_RE = /^ca-pub-\d{10,20}$/
const UNIT_RE = { adsense: /^\d{5,20}$/, adfit: /^DAN-[A-Za-z0-9]{6,40}$/ } as const

const flag = (v: string | undefined) => v === '1' || v?.toLowerCase() === 'true'

/** Google Cloud project ids: 6 to 30 lower-case letters, digits and hyphens, starting with a letter. */
const PROJECT_ID_RE = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/

function gcpProjectId(raw: string | undefined, warnings: string[]): string {
  const v = raw?.trim() ?? ''
  if (!v || PROJECT_ID_RE.test(v)) return v
  warnings.push('GCP_PROJECT_ID is not a Google Cloud project id; ignored')
  return ''
}

function integer(env: Env, name: string, fallback: number, warnings: string[], min = 0): number {
  const raw = env[name]?.trim()
  if (!raw) return fallback
  const n = Number(raw)
  if (Number.isSafeInteger(n) && n >= min) return n
  const what = min === 0 ? 'a non-negative integer' : `an integer of at least ${min}`
  warnings.push(`${name} must be ${what}; using ${fallback}`)
  return fallback
}

const LOCAL_HTTP_RE = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

/**
 * Settings that are fine on a laptop but wrong for the public service. Fatal problems go to
 * `errors` (the server does not start); the rest are warnings, and a missing or plain-http
 * PUBLIC_ORIGIN turns bulk unsubscribe off (sign-in's redirect URI and cookie flags come from it).
 */
function productionChecks(config: ServerEnvConfig, warnings: string[], errors: string[]) {
  const a = config.app
  if (config.fake) errors.push('YT_FAKE must not be set with NODE_ENV=production')
  const o = a.publicOrigin
  if (!o.startsWith('https:') && !LOCAL_HTTP_RE.test(o)) {
    if (a.oauthClientId) {
      warnings.push('PUBLIC_ORIGIN must be an https origin in production: bulk unsubscribe is off')
      a.oauthClientId = ''
      a.oauthClientSecret = ''
    } else {
      warnings.push('PUBLIC_ORIGIN must be an https origin in production')
    }
  }
  if (o.startsWith('https:') && !a.hsts) warnings.push('HSTS is off for an https PUBLIC_ORIGIN')
}

/** The quota split between lookups and bulk unsubscribe (docs/HOSTING.md "할당량 계산"). */
function quotaChecks(a: AppConfig, warnings: string[]) {
  if (a.dailyQuota + a.unsubDailyUnits > a.projectQuota) {
    warnings.push('DAILY_QUOTA + UNSUB_DAILY_UNITS is more than PROJECT_QUOTA')
  }
  if (a.oauthClientId && a.unsubPerDay * DELETE_COST > a.unsubDailyUnits) {
    warnings.push(
      `UNSUB_PER_DAY × ${DELETE_COST} is more than UNSUB_DAILY_UNITS: ` +
        'one account can use up the unsubscribe share',
    )
  }
}

function origin(value: string | undefined): string {
  const raw = value?.trim()
  if (!raw) return ''
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : ''
  } catch {
    return ''
  }
}

function parseSlots(
  raw: string | undefined,
  provider: 'adsense' | 'adfit',
): AdsConfig['slots'] | string {
  let data: unknown
  try {
    data = JSON.parse(raw ?? '')
  } catch {
    return 'ADS_SLOTS is not valid JSON'
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'ADS_SLOTS must be an object'
  const out: Partial<Record<AdPlacement, AdSlotConfig>> = {}
  for (const [name, value] of Object.entries(data)) {
    if (!PLACEMENTS.includes(name as AdPlacement)) return `ADS_SLOTS: unknown placement "${name}"`
    const s = (value ?? {}) as Partial<AdSlotConfig>
    if (typeof s.unit !== 'string' || !UNIT_RE[provider].test(s.unit)) {
      return `ADS_SLOTS.${name}.unit is not a ${provider} unit id`
    }
    for (const side of ['width', 'height'] as const) {
      const n = s[side]
      if (!Number.isInteger(n) || n! < 1 || n! > 2000) {
        return `ADS_SLOTS.${name}.${side} must be an integer between 1 and 2000`
      }
    }
    out[name as AdPlacement] = { unit: s.unit, width: s.width!, height: s.height! }
  }
  if (Object.keys(out).length === 0) return 'ADS_SLOTS has no slots'
  return out
}

/** APP_ORIGIN: an https origin, or http on this machine (a local check of the split setup). */
function appOriginOf(env: Env, warnings: string[]): string {
  const raw = env.APP_ORIGIN?.trim()
  if (!raw) return ''
  const o = origin(raw)
  if (o.startsWith('https:') || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return o
  warnings.push('APP_ORIGIN must be an https origin; ignored (no CORS)')
  return ''
}

/** `appOrigin`: the page that embeds the ad frame (APP_ORIGIN, else PUBLIC_ORIGIN). */
function parseAds(env: Env, appOrigin: string, warnings: string[]): AdsConfig {
  const provider = env.ADS_PROVIDER?.trim().toLowerCase() ?? ''
  if (provider === '' || provider === 'none') return ADS_OFF
  const off = (why: string): AdsConfig => {
    warnings.push(`ads are off: ${why}`)
    return ADS_OFF
  }
  if (provider !== 'adsense' && provider !== 'adfit') {
    return off('ADS_PROVIDER must be adsense, adfit or none')
  }
  const rawFrame = env.ADS_FRAME_ORIGIN?.trim().replace(/\/$/, '') ?? ''
  const frameOrigin = HTTPS_ORIGIN_RE.test(rawFrame) ? origin(rawFrame) : ''
  if (!frameOrigin) return off('ADS_FRAME_ORIGIN must be an https origin')
  if (!appOrigin) return off('PUBLIC_ORIGIN is required (who may embed the ad frame)')
  // The frame must be another origin, or ad scripts could read the app's data.
  if (new URL(frameOrigin).host === new URL(appOrigin).host) {
    return off('ADS_FRAME_ORIGIN must use a different host than the app')
  }
  const client = provider === 'adsense' ? (env.ADS_CLIENT?.trim() ?? '') : ''
  if (provider === 'adsense' && !ADSENSE_CLIENT_RE.test(client)) {
    return off('ADS_CLIENT must be an AdSense publisher id (ca-pub- and digits)')
  }
  const slots = parseSlots(env.ADS_SLOTS, provider)
  if (typeof slots === 'string') return off(slots)
  return {
    enabled: true,
    provider,
    client,
    frameOrigin,
    slots,
  }
}

export interface LoadedConfig {
  config: ServerEnvConfig
  warnings: string[]
  /** Settings the server must not start with (cloud/main.ts exits). */
  errors: string[]
}

export function loadConfig(env: Env): LoadedConfig {
  const warnings: string[] = []
  const errors: string[] = []
  const production = env.NODE_ENV?.trim() === 'production'
  const publicOrigin = origin(env.PUBLIC_ORIGIN)
  if (env.PUBLIC_ORIGIN?.trim() && !publicOrigin) warnings.push('PUBLIC_ORIGIN is not a valid URL')
  const appOrigin = appOriginOf(env, warnings)
  const fake = flag(env.YT_FAKE)
  const dailyQuota = integer(env, 'DAILY_QUOTA', 7000, warnings)
  const projectQuota = integer(env, 'PROJECT_QUOTA', 10_000, warnings)
  const config: ServerEnvConfig = {
    port: integer(env, 'PORT', 8787, warnings),
    host: env.HOST?.trim() || '127.0.0.1',
    dataDir: path.resolve(env.DATA_DIR?.trim() || 'data'),
    fake,
    app: {
      // Fake mode never talks to YouTube, so a real key is never used there.
      apiKey: fake ? 'fake' : (env.YT_API_KEY?.trim() ?? ''),
      oauthClientId: fake ? 'fake' : (env.OAUTH_CLIENT_ID?.trim() ?? ''),
      oauthClientSecret: fake ? 'fake' : (env.OAUTH_CLIENT_SECRET?.trim() ?? ''),
      oauthTesting: flag(env.OAUTH_TESTING),
      testerPasscode: env.TESTER_PASSCODE?.trim() ?? '',
      discordWebhook: discordWebhook(env.DISCORD_WEBHOOK_URL, warnings),
      gcpProjectId: gcpProjectId(env.GCP_PROJECT_ID, warnings),
      unsubPerDay: integer(env, 'UNSUB_PER_DAY', 30, warnings),
      unsubDailyUnits: integer(
        env,
        'UNSUB_DAILY_UNITS',
        Math.max(0, projectQuota - dailyQuota),
        warnings,
      ),
      fake,
      supportUrl: httpsUrl(env, 'SUPPORT_URL', warnings),
      dailyQuota,
      projectQuota,
      clientDailyUnits: integer(env, 'CLIENT_DAILY_UNITS', 1500, warnings),
      ratePerMinute: integer(env, 'RATE_PER_MINUTE', 60, warnings, 1),
      trustProxy: trustProxyOf(env.TRUST_PROXY, warnings),
      onFly: !!env.FLY_APP_NAME,
      publicOrigin,
      appOrigin,
      hsts: flag(env.HSTS),
      distDir: path.resolve(env.DIST_DIR?.trim() || 'dist'),
      ads: parseAds(env, appOrigin || publicOrigin, warnings),
    },
  }
  if (!config.app.apiKey) warnings.push('YT_API_KEY is not set: enrichment is off')
  if (!!config.app.oauthClientId !== !!config.app.oauthClientSecret) {
    warnings.push('OAUTH_CLIENT_ID and OAUTH_CLIENT_SECRET go together: bulk unsubscribe is off')
    config.app.oauthClientId = ''
    config.app.oauthClientSecret = ''
  }
  if (production) productionChecks(config, warnings, errors)
  const a = config.app
  quotaChecks(a, warnings)
  if (a.oauthTesting && a.oauthClientId && !a.testerPasscode) {
    warnings.push('TESTER_PASSCODE is not set: test-user requests are off')
  } else if (a.oauthTesting && a.oauthClientId && !a.discordWebhook && !a.fake) {
    warnings.push('DISCORD_WEBHOOK_URL is not set: test-user requests are off')
  } else if (a.testerPasscode && a.testerPasscode.length < 8) {
    warnings.push('TESTER_PASSCODE is short; use 8 characters or more')
  }
  return { config, warnings, errors }
}
