/**
 * Contract between the hosted Subsift server (cloud/) and the browser app.
 *
 * The hosted app is for anyone with a phone and a Takeout file: no clone, no API key. The Takeout
 * is parsed in the browser (src/workers/) and never uploaded. The server answers questions about
 * public YouTube data: channel details and video lengths, looked up by ID with the operator's API
 * key and cached for everyone. Requests carry IDs only, never watch times, titles or the history
 * itself, and the server does not log request bodies.
 *
 * Bulk unsubscribe also goes through the server: Google sign-in is a server-side code flow, the
 * access token stays in the server's memory, and the browser holds only a session cookie. That is
 * what lets the server cap each account's daily unsubscribes and count the project's quota.
 *
 * Paths are relative so the app also works from a sub-folder.
 */
import type { ChannelEnrichment } from './analysis'

export const CLOUD_API_VERSION = 1

export const CLOUD_PATHS = {
  /** GET → CloudConfig. Its presence (JSON with version 1) is how the app detects hosted mode. */
  config: 'api/v1/config',
  /** POST ChannelsRequest → ChannelsResponse */
  channels: 'api/v1/channels',
  /** POST VideosRequest → VideosResponse */
  videos: 'api/v1/videos',
  /** GET → QuotaStatus */
  quota: 'api/v1/quota',
  /**
   * GET, as a page navigation: Google's consent page, then `signInCallback`, then back to the
   * app's result screen with `?signin=` (SignInResult).
   */
  signIn: 'api/v1/auth/start',
  /** GET: where Google sends the browser back. Not called by the app. */
  signInCallback: 'api/v1/auth/callback',
  /** POST → { ok: true }. Ends the session and revokes the token at Google. */
  signOut: 'api/v1/auth/signout',
  /** GET → UnsubAccount */
  account: 'api/v1/unsub/account',
  /** POST (empty body) → SubscriptionsResponse. Lists the account's subscriptions. */
  subscriptions: 'api/v1/unsub/subscriptions',
  /** POST UnsubscribeRequest → UnsubscribeResponse */
  unsubscribe: 'api/v1/unsub/delete',
  /** GET → { ok: true } (load balancer health check) */
  health: 'api/v1/health',
} as const

/**
 * Headers the same-origin proxy in front of the server (functions/api/, Cloudflare Pages) adds.
 * It removes any the browser sent first, so only the proxy can set them.
 */
export const PROXY_HEADERS = {
  /** The visitor's address as Cloudflare saw it (CF-Connecting-IP at the Pages Function). */
  clientIp: 'x-subsift-client-ip',
  /** The shared secret (PROXY_SECRET) that tells the server a request came through the proxy. */
  secret: 'x-subsift-proxy',
} as const

/** Most IDs accepted in one request. The server answers 400 above this. */
export const MAX_CHANNEL_IDS = 50
export const MAX_VIDEO_IDS = 200

/** `UC` + 22 base64url characters. */
export const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/
/** 11 base64url characters. */
export const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/

export interface ChannelsRequest {
  ids: string[]
}

export interface VideosRequest {
  ids: string[]
}

/**
 * Why some IDs were not answered. The app keeps going without them (stats simply lack lengths
 * or activity) and may ask again later.
 * - quota: the operator's daily YouTube quota is used up (resets at midnight Pacific time)
 * - rate_limited: this client asked too much too fast, or used up its share for today
 * - unavailable: enrichment is off (no API key) or YouTube failed
 */
export type CloudErrorCode = 'quota' | 'rate_limited' | 'unavailable'

export interface ChannelsResponse {
  version: typeof CLOUD_API_VERSION
  /** Keyed by channel ID. `found: false` = deleted/terminated channel. */
  channels: Record<string, ChannelEnrichment>
  /** Requested IDs that got no answer this time (see `error`). */
  pending: string[]
  error?: CloudErrorCode
}

export interface VideosResponse {
  version: typeof CLOUD_API_VERSION
  /** Seconds, keyed by video ID. null = the API has no such video (deleted/private). */
  durations: Record<string, number | null>
  pending: string[]
  error?: CloudErrorCode
}

/** Where an ad may appear. Never next to the decision buttons or inside the swipe area. */
export type AdPlacement = 'summary' | 'result' | 'insights'

export interface AdSlotConfig {
  /** Provider unit ID (AdSense data-ad-slot, AdFit data-ad-unit). */
  unit: string
  width: number
  height: number
}

export interface AdsConfig {
  enabled: boolean
  provider: 'adsense' | 'adfit' | 'none'
  /** AdSense publisher ID (ca-pub-…); empty for other providers. */
  client: string
  /**
   * Origin of the ad frame page, e.g. https://ads.example.com. Ads run only inside a sandboxed
   * iframe from this separate origin, so ad scripts cannot read the app's IndexedDB or DOM.
   */
  frameOrigin: string
  slots: Partial<Record<AdPlacement, AdSlotConfig>>
}

export const ADS_OFF: AdsConfig = {
  enabled: false,
  provider: 'none',
  client: '',
  frameOrigin: '',
  slots: {},
}

/** GET api/v1/config */
export interface CloudConfig {
  version: typeof CLOUD_API_VERSION
  /** False when the server has no YouTube API key: the app works, without thumbnails/lengths. */
  enrichment: boolean
  /** Bulk unsubscribe is set up (OAuth client and secret). False = the feature is hidden. */
  bulkUnsubscribe: boolean
  ads: AdsConfig
  /** Operator's tip/support page (https:), shown after the result. Empty = hidden. Optional for older servers. */
  supportUrl?: string
}

/**
 * What is left of the operator's YouTube quota today, estimated by the server: the project's
 * quota minus what lookups and bulk unsubscribe spent. An estimate, never a promise.
 */
export interface QuotaStatus {
  version: typeof CLOUD_API_VERSION
  /** Units left today (Pacific day); 0 once YouTube said the quota is gone. */
  unitsLeft: number
  /** The project's daily quota the estimate starts from. */
  dailyUnits: number
}

/** Query parameter the sign-in callback adds to the app's URL. */
export const SIGN_IN_PARAM = 'signin'

/**
 * How sign-in went: ok; denied (the user refused); scope (YouTube access left unchecked);
 * failed (anything else).
 */
export type SignInResult = 'ok' | 'denied' | 'scope' | 'failed'

export interface MyChannel {
  id: string
  title: string
  /** https only, or '' (shown as a letter avatar). */
  thumbnailUrl: string
}

/** GET api/v1/unsub/account */
export interface UnsubAccount {
  version: typeof CLOUD_API_VERSION
  signedIn: boolean
  /** The YouTube channel the session acts for; null when the account has none. */
  channel?: MyChannel | null
  /** When the sign-in ends (Unix ms). */
  expiresAt?: number
  /** Channels this account may still unsubscribe today (signed in only). */
  leftToday?: number
  /** Channels one account may unsubscribe per Pacific day. */
  perDay: number
}

export interface SubscriptionsResponse {
  version: typeof CLOUD_API_VERSION
  /** Channels the account subscribes to. */
  channelIds: string[]
}

export interface UnsubscribeRequest {
  channelId: string
}

/**
 * Why an unsubscribe-flow request failed.
 * - auth: no session, or Google no longer accepts its token: sign in again
 * - quota: the project's quota is gone for today
 * - account_limit: this account used its share for today
 * - rate_limited / backend: YouTube or the server is busy; try again shortly
 * - forbidden: YouTube refused (`reason` has its code)
 * - not_listed: list the subscriptions first
 * - bad_request: malformed request
 */
export type UnsubErrorCode =
  | 'auth'
  | 'quota'
  | 'account_limit'
  | 'rate_limited'
  | 'backend'
  | 'forbidden'
  | 'not_listed'
  | 'bad_request'

/** Body of every unsubscribe-flow error, with a 4xx/5xx status. */
export interface UnsubError {
  version: typeof CLOUD_API_VERSION
  error: UnsubErrorCode
  /** YouTube's reason code, for `forbidden`. */
  reason?: string
}

export interface UnsubscribeResponse {
  version: typeof CLOUD_API_VERSION
  /** done: unsubscribed now; not_subscribed: the account does not subscribe (any more). */
  result: 'done' | 'not_subscribed'
  /** Channels this account may still unsubscribe today. */
  leftToday: number
}

/** subscriptions.delete costs 50 units; subscriptions.list 1 per page of 50. */
export const DELETE_COST = 50
