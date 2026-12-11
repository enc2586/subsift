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
  /** No channel (deleted/private video, or the URL had no channel ID). */
  unknownChannel: number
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
  /** 0..1 */
  shortsRatio: number
  /** Up to 5, newest first. */
  recentVideos: RecentVideo[]
}

export type Suggestion = 'never' | 'stale' | 'rare' | 'neutral' | 'frequent'

export interface ChannelReport {
  channelId: string
  title: string
  url: string
  stats: ChannelStats
  suggestion: Suggestion
}

export interface StatsResult {
  channels: ChannelReport[]
  /** Reference time (latest watch in history). */
  now: number
  /** Earliest watch in history, or null when empty. */
  firstAt: number | null
  totalWatches365d: number
}
