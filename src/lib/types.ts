/** One watch, after the parsing rules have been applied. */
export interface WatchEvent {
  /** 11-char YouTube video ID, or null if the URL had none. */
  videoId: string | null
  /** `UC…` channel ID. */
  channelId: string
  /** Unix ms. */
  watchedAt: number
  isShorts: boolean
  /** Video title with the "Watched …" / "… 시청했습니다." wrapper removed. */
  title: string
  /** Channel name as recorded with this watch (absent in data imported by older versions). */
  channelTitle?: string
}

export interface Subscription {
  channelId: string
  url: string
  title: string
}

export interface ParseCounts {
  /** Entries in the watch history (JSON array elements or HTML entry cells). */
  total: number
  /** Entries that became WatchEvents. */
  kept: number
  ads: number
  music: number
  /**
   * Activity that is not a video watch (community post views, unavailable posts,
   * searches, other non-video links).
   */
  nonWatch: number
  /** No channel (deleted/private video, or the URL had no channel ID), or no readable time. */
  unknownChannel: number
  /**
   * The part of unknownChannel whose time could not be read (e.g. an HTML export whose
   * dates are in a language the parser does not know). Not a separate bucket.
   */
  badDate: number
}

export interface ParsedTakeout {
  events: WatchEvent[]
  subscriptions: Subscription[]
  counts: ParseCounts
  /** Which input file was used for each part (for showing the user). */
  sources: { history: string | null; subscriptions: string | null }
}

export interface RecentVideo {
  videoId: string | null
  title: string
  watchedAt: number
  /** Set for a `/shorts/` URL, or a known length of at most SHORTS_MAX_SECONDS. */
  short?: true
}

/** Watch counts by video format. Watches of unknown length are in neither. */
export interface FormatCounts {
  short: number
  long: number
}

export interface ChannelStats {
  totalWatches: number
  watches90d: number
  watches365d: number
  uniqueVideos: number
  lastWatchedAt: number | null
  firstWatchedAt: number | null
  /** 0..1 */
  share365d: number
  /** 1-based, competition ranking (ties share a rank). */
  rank365d: number
  /** 24 numbers, oldest month first, last element = month of `now`. */
  monthly: number[]
  /**
   * 0..1. With known video durations (hosted lookups): share of watches whose video is
   * at most SHORTS_MAX_SECONDS long, among watches with a known duration. Otherwise: `/shorts/` URLs.
   */
  shortsRatio: number
  /**
   * Added in stats version 4: watches counted separately as Shorts and long-form, over the whole
   * history and the last 365 days (see formatOf).
   */
  formats?: FormatCounts & { short365d: number; long365d: number }
  /** Up to 5, newest first. */
  recentVideos: RecentVideo[]
  /**
   * Hosted lookups only (needs video durations). Sum of the lengths of watched videos, in
   * seconds: an upper bound, since Takeout does not record how long each video was watched.
   */
  watchTimeSec?: number
  watchTime365dSec?: number
  /** 0..1, share of watches whose video duration is known (how complete watchTimeSec is). */
  durationCoverage?: number
  watchTime30dSec?: number
  watchTime90dSec?: number
  /** Known video lengths watched 365–730 days before `now`. */
  watchTimePrev365dSec?: number
  /*
   * Added in stats version 2. Optional so that imports stored by older versions still render
   * (the UI falls back when they are missing).
   */
  watches30d?: number
  /** Watches 365–730 days before `now` (the year before the last 365 days). */
  watchesPrev365d?: number
  /** Distinct local calendar days with a watch in the last 365 days. */
  activeDays365d?: number
  /** Monthly watches over the whole history (same span for every channel). */
  history?: MonthlyHistory
}

/** Monthly series. Month keys are `year * 12 + month0` in local time. */
export interface MonthlyHistory {
  /** Month key of counts[0]. The last element is the month of `now`. */
  start: number
  counts: number[]
  /** Hosted lookups only: sum of known video lengths per month, seconds. */
  sec?: number[]
  /** Hosted lookups only (stats version 5): the part of `sec` that is Shorts. */
  shortSec?: number[]
}

/** Channel activity from the YouTube Data API (hosted lookups only). */
export interface ChannelActivity {
  /** Unix ms; null = no public uploads. */
  lastUploadAt: number | null
  videoCount?: number
  subscriberCount?: number
  /** Reference time for lastUploadAt (EnrichmentInput.asOf). */
  asOf: number
  /** Of the channel's newest uploads we know (`recentTotal`, max RECENT_UPLOADS), how many I watched. */
  recentWatched?: number
  recentTotal?: number
}

/**
 * 'inactive' (hosted lookups only; shown as "No uploads in the past year"): the channel's newest
 * public upload is older than INACTIVE_DAYS (365), or it has none; replaces 'rare' / 'neutral'
 * (never overrides never/stale/frequent).
 */
export type Suggestion = 'never' | 'stale' | 'inactive' | 'rare' | 'neutral' | 'frequent'

export interface ChannelReport {
  channelId: string
  title: string
  url: string
  stats: ChannelStats
  suggestion: Suggestion
  /** Only with channel details from the hosted lookups. */
  activity?: ChannelActivity
  /**
   * YouTube returned no such channel: deleted, terminated or hidden by its owner (the API does not
   * say which). Only known when channel lookups ran.
   */
  gone?: true
}

export interface StatsResult {
  channels: ChannelReport[]
  /** Reference time (latest watch in history). */
  now: number
  /** Earliest watch in history, or null when empty. */
  firstAt: number | null
  totalWatches365d: number
}
