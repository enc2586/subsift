/**
 * Contract between the local analysis server (server/) and the browser app.
 *
 * The server reads a Takeout from the inbox folder, parses it with the same code as the browser
 * (src/lib/parse-files.ts), enriches it with the YouTube Data API (API key stays on the server),
 * and serves the result as JSON. Paths are relative so the app also works from a sub-folder.
 *
 * Privacy: the analysis contains the watch history. The server binds to 127.0.0.1 and is reached
 * from other devices only through `tailscale serve` (tailnet only). It never leaves the machine.
 */
import type { HistoryFormat } from './parse-files'
import type { Msg } from './i18n/msg'
import type { ParseCounts, Subscription, WatchEvent } from './types'

export const ANALYSIS_VERSION = 1
/**
 * Bumped when parsing extracts more from the same Takeout, so the server re-parses an existing
 * analysis file. 2: WatchEvent.channelTitle. 3: none in parsing; video lengths now cover
 * unsubscribed channels too, so a finished analysis has to be enriched again.
 */
export const PARSER_REVISION = 3

/** Relative URLs of the server API (resolved against the page URL). */
export const API_PATHS = {
  /** GET → ServerStatus (JSON). */
  status: 'api/status',
  /** GET → Analysis (JSON, may be served with Content-Encoding: gzip). 404 when none yet. */
  analysis: 'api/analysis',
  /** GET → ServerConfig (JSON). */
  config: 'api/config',
  /** POST → 202, re-reads the inbox and re-runs analysis + enrichment. */
  analyze: 'api/analyze',
} as const

/** How many of a channel's newest uploads the server keeps for the card. */
export const RECENT_UPLOADS = 6

/** One of a channel's newest public uploads (playlistItems.list + videos.list). */
export interface UploadedVideo {
  id: string
  title: string
  /** Unix ms (contentDetails.videoPublishedAt). */
  publishedAt: number
  /** https://i.ytimg.com/… (16:9). */
  thumbnailUrl?: string
  /** Absent until videos.list ran, or when hidden. */
  viewCount?: number
  durationSec?: number
}

/** Per-channel data from the YouTube Data API, fetched by the server. */
export interface ChannelEnrichment {
  /** False when the API returned no item (channel deleted/terminated). */
  found: boolean
  thumbnailUrl?: string
  /** e.g. "@name" (snippet.customUrl). */
  handle?: string
  /** Channel description (snippet.description). Untrusted text: never render as HTML. */
  description?: string
  /** Newest first, up to RECENT_UPLOADS. Empty = no public uploads. Absent = not fetched yet. */
  recentUploads?: UploadedVideo[]
  /** Absent when hidden by the channel. */
  subscriberCount?: number
  /** Public video count (statistics.videoCount). */
  videoCount?: number
  /** Channel creation time (snippet.publishedAt), Unix ms. */
  createdAt?: number
  /**
   * Newest upload (uploads playlist, contentDetails.videoPublishedAt), Unix ms.
   * null = the channel has no public uploads. Absent = not fetched yet.
   */
  lastUploadAt?: number | null
  /** Uploads within 90 / 365 days before `fetchedAt`, counted from the newest 50 uploads (max 50). */
  uploads90d?: number
  uploads365d?: number
  /** Unix ms of the API call. */
  fetchedAt: number
}

export interface EnrichmentStatus {
  /** False when no API key is configured (private/config.json). Everything else is then empty. */
  enabled: boolean
  /** True when every subscribed channel and every watched video of them has data. */
  complete: boolean
  /** Channels / videos still without data (quota ran out, or not fetched yet). */
  pendingChannels: number
  pendingVideos: number
  /** Quota units spent today (Pacific time day, like the API quota). */
  unitsUsedToday: number
  /**
   * Message for the UI, e.g. quota exceeded or invalid key: Korean text from the local server, a
   * catalog message in hosted mode.
   */
  error?: string | Msg
}

export interface Analysis {
  version: typeof ANALYSIS_VERSION
  /** PARSER_REVISION used (absent = 1). */
  parser?: number
  /** Changes whenever the content changes. The app re-imports when it differs from the stored id. */
  id: string
  /** Unix ms. Also the reference time for channel activity (uploads90d etc.). */
  generatedAt: number
  /** The Takeout file(s) used. `name` joins split parts with ", ". */
  source: { name: string; size: number; modifiedAt: number }
  historyFormat: HistoryFormat
  counts: ParseCounts
  sources: { history: string | null; subscriptions: string | null }
  /** Catalog messages (older analysis files have plain Korean strings). */
  notes: (Msg | string)[]
  includeMusic: boolean
  subscriptions: Subscription[]
  events: WatchEvent[]
  /** Keyed by channel ID; only subscribed channels. */
  channels: Record<string, ChannelEnrichment>
  /**
   * Video length in seconds, keyed by video ID, for watched videos of subscribed channels.
   * null = the API has no such video (deleted/private). Absent = not fetched yet.
   */
  videoDurations: Record<string, number | null>
  enrichment: EnrichmentStatus
}

export type ServerState = 'idle' | 'analyzing' | 'enriching' | 'error'

/** GET api/status */
export interface ServerStatus {
  version: typeof ANALYSIS_VERSION
  state: ServerState
  /** Present once an analysis file exists (it stays readable while a new run is in progress). */
  analysis: {
    id: string
    generatedAt: number
    sourceName: string
    enrichment: EnrichmentStatus
  } | null
  /** True when the inbox has a Takeout file. */
  inboxHasTakeout: boolean
  /** Inbox folder relative to the repository, for showing the user (e.g. "private/inbox"). */
  inbox: string
  /** Korean progress or error message. */
  message?: string
  /** 0..100 when known (parse progress, enrichment progress). */
  percent?: number
}

/** GET api/config. The API key is never sent to the browser. */
export interface ServerConfig {
  oauthClientId: string
  /** Whether the server has an API key (for showing "썸네일·영상 길이 사용 중"). */
  hasApiKey: boolean
}

/** Videos up to this length count as Shorts when durations are known (YouTube's limit since 2024-10). */
export const SHORTS_MAX_SECONDS = 180
