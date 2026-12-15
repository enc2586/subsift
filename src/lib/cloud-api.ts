/**
 * Contract between the hosted Subsift server (cloud/) and the browser app.
 *
 * The hosted app is for anyone with a phone and a Takeout file: no clone, no API key. The Takeout
 * is parsed in the browser (src/workers/) and never uploaded. The server only answers questions
 * about public YouTube data: channel details and video lengths, looked up by ID with the
 * operator's API key and cached for everyone. Requests carry IDs only, never watch times, titles
 * or the history itself, and the server does not log request bodies.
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
  /**
   * GET → QuotaStatus. POST QuotaReport → QuotaStatus: the app reports what a bulk-unsubscribe
   * run spent, since those calls go from the browser straight to Google.
   */
  quota: 'api/v1/quota',
  /** GET → { ok: true } (load balancer health check) */
  health: 'api/v1/health',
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
  /** OAuth client for bulk unsubscribe (GIS token client). Empty = the feature is hidden. */
  oauthClientId: string
  ads: AdsConfig
  /** Operator's tip/support page (https:), shown after the result. Empty = hidden. Optional for older servers. */
  supportUrl?: string
}

/**
 * What is left of the operator's YouTube quota today, estimated by the server. Bulk unsubscribe
 * runs on the same project as the lookups, but its calls go from the browser to Google, so the
 * server knows about them only from the app's reports (QuotaReport). An estimate, never a promise.
 */
export interface QuotaStatus {
  version: typeof CLOUD_API_VERSION
  /** Units left today (Pacific day); 0 once anyone saw YouTube say the quota is gone. */
  unitsLeft: number
  /** The project's daily quota the estimate starts from. */
  dailyUnits: number
}

/** POST api/v1/quota. Counts only: no IDs, nothing about the account. */
export interface QuotaReport {
  /** Units a run spent since its last report (list pages + 50 per delete call). */
  units: number
  /** YouTube answered quotaExceeded. */
  exhausted?: boolean
}

/** The largest `units` one report may carry. */
export const MAX_QUOTA_REPORT = 10_000
