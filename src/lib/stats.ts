import { SHORTS_MAX_SECONDS } from './analysis'
import type { ChannelEnrichment } from './analysis'
import type {
  ChannelActivity,
  ChannelReport,
  ChannelStats,
  RecentVideo,
  StatsResult,
  Subscription,
  Suggestion,
  WatchEvent,
} from './types'

export const DAY = 86_400_000

export interface Thresholds {
  /** Last watch older than this many days → 'stale'. */
  staleDays: number
  /** 1..rareMax watches in the last 365 days → 'rare'. */
  rareMax: number
  /** At least this many watches in the last 90 days → 'frequent'. */
  frequent90d: number
  /** rank365d within the top ceil(subCount * ratio) → 'frequent'. */
  frequentTopRatio: number
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  staleDays: 365,
  rareMax: 2,
  frequent90d: 5,
  frequentTopRatio: 0.2,
}

/** Server data that enriches the stats (see Analysis in analysis.ts). */
export interface EnrichmentInput {
  videoDurations: Record<string, number | null>
  channels: Record<string, ChannelEnrichment>
  /** Analysis.generatedAt: reference time of the channel activity. */
  asOf: number
}

export interface StatsOptions {
  enrichment?: EnrichmentInput
  thresholds?: Thresholds
  /** Minutes to add to UTC for month bucketing. App passes -new Date().getTimezoneOffset(). */
  tzOffsetMinutes?: number
  /** Override the reference time (default: latest watch in history). */
  now?: number
}

const MONTHS = 24
const RECENT = 5

interface Acc {
  sub: Subscription
  total: number
  w90: number
  w365: number
  shorts: number
  videos: Set<string>
  first: number | null
  last: number | null
  monthly: number[]
  recent: RecentVideo[]
  wt: number
  wt365: number
  known: number
  knownShorts: number
}

function monthKey(t: number, tzMs: number): number {
  const d = new Date(t + tzMs)
  return d.getUTCFullYear() * 12 + d.getUTCMonth()
}

/** Keeps `list` sorted newest first with at most RECENT items. */
function pushRecent(list: RecentVideo[], e: WatchEvent): void {
  if (list.length === RECENT && e.watchedAt <= list[RECENT - 1].watchedAt) return
  let i = list.length
  while (i > 0 && list[i - 1].watchedAt < e.watchedAt) i--
  list.splice(i, 0, { videoId: e.videoId, title: e.title, watchedAt: e.watchedAt })
  if (list.length > RECENT) list.pop()
}

export function computeStats(
  events: WatchEvent[],
  subs: Subscription[],
  opts: StatsOptions = {},
): StatsResult {
  const thresholds = opts.thresholds ?? DEFAULT_THRESHOLDS
  const tzMs = (opts.tzOffsetMinutes ?? 0) * 60_000

  let maxAt = -Infinity
  let minAt = Infinity
  for (const e of events) {
    if (e.watchedAt > maxAt) maxAt = e.watchedAt
    if (e.watchedAt < minAt) minAt = e.watchedAt
  }
  const hasEvents = events.length > 0
  const now = opts.now ?? (hasEvents ? maxAt : Date.now())
  const firstAt = hasEvents ? minAt : null

  const from90 = now - 90 * DAY
  const from365 = now - 365 * DAY
  const nowMonth = monthKey(now, tzMs)

  const accs = new Map<string, Acc>()
  for (const sub of subs) {
    if (accs.has(sub.channelId)) continue
    accs.set(sub.channelId, {
      sub,
      total: 0,
      w90: 0,
      w365: 0,
      shorts: 0,
      videos: new Set(),
      first: null,
      last: null,
      monthly: new Array<number>(MONTHS).fill(0),
      recent: [],
      wt: 0,
      wt365: 0,
      known: 0,
      knownShorts: 0,
    })
  }

  const durations = opts.enrichment?.videoDurations
  let totalWatches365d = 0
  for (const e of events) {
    const t = e.watchedAt
    const in365 = t >= from365 && t <= now
    if (in365) totalWatches365d++
    const a = accs.get(e.channelId)
    if (!a) continue
    a.total++
    if (in365) {
      a.w365++
      if (t >= from90) a.w90++
    }
    if (e.isShorts) a.shorts++
    if (durations && e.videoId !== null) {
      const d = durations[e.videoId]
      if (typeof d === 'number') {
        a.known++
        a.wt += d
        if (in365) a.wt365 += d
        if (d <= SHORTS_MAX_SECONDS) a.knownShorts++
      }
    }
    if (e.videoId !== null) a.videos.add(e.videoId)
    if (a.first === null || t < a.first) a.first = t
    if (a.last === null || t > a.last) a.last = t
    const idx = MONTHS - 1 - (nowMonth - monthKey(t, tzMs))
    if (idx >= 0 && idx < MONTHS) a.monthly[idx]++
    pushRecent(a.recent, e)
  }

  const list = [...accs.values()]

  // Competition ranking by w365 desc: rank = 1 + number of channels with strictly more.
  const sorted = list.map((a) => a.w365).sort((x, y) => y - x)
  const rankOf = new Map<number, number>()
  sorted.forEach((v, i) => {
    if (!rankOf.has(v)) rankOf.set(v, i + 1)
  })

  const subCount = list.length
  const channels: ChannelReport[] = list.map((a) => {
    const stats: ChannelStats = {
      totalWatches: a.total,
      watches90d: a.w90,
      watches365d: a.w365,
      uniqueVideos: a.videos.size,
      lastWatchedAt: a.last,
      firstWatchedAt: a.first,
      share365d: totalWatches365d > 0 ? a.w365 / totalWatches365d : 0,
      rank365d: rankOf.get(a.w365) ?? subCount,
      monthly: a.monthly,
      shortsRatio: a.known > 0 ? a.knownShorts / a.known : a.total > 0 ? a.shorts / a.total : 0,
      recentVideos: a.recent,
    }
    if (durations) {
      stats.watchTimeSec = a.wt
      stats.watchTime365dSec = a.wt365
      stats.durationCoverage = a.total > 0 ? a.known / a.total : 0
    }
    const activity = activityOf(opts.enrichment?.channels[a.sub.channelId], opts.enrichment?.asOf)
    return {
      channelId: a.sub.channelId,
      title: a.sub.title,
      url: a.sub.url,
      stats,
      suggestion: suggest(stats, subCount, now, thresholds, activity),
      ...(activity ? { activity } : {}),
    }
  })

  return { channels, now, firstAt, totalWatches365d }
}

function activityOf(
  e: ChannelEnrichment | undefined,
  asOf: number | undefined,
): ChannelActivity | undefined {
  if (!e || !e.found || e.lastUploadAt === undefined || asOf === undefined) return undefined
  return {
    lastUploadAt: e.lastUploadAt,
    uploads90d: e.uploads90d ?? 0,
    uploads365d: e.uploads365d ?? 0,
    ...(e.videoCount !== undefined ? { videoCount: e.videoCount } : {}),
    ...(e.subscriberCount !== undefined ? { subscriberCount: e.subscriberCount } : {}),
    asOf,
  }
}

export function suggest(
  s: ChannelStats,
  subCount: number,
  now: number,
  t: Thresholds = DEFAULT_THRESHOLDS,
  activity?: ChannelActivity,
): Suggestion {
  const base = baseSuggestion(s, subCount, now, t)
  if (
    activity &&
    (base === 'rare' || base === 'neutral') &&
    (activity.lastUploadAt === null || activity.lastUploadAt < activity.asOf - t.staleDays * DAY)
  ) {
    return 'inactive'
  }
  return base
}

function baseSuggestion(s: ChannelStats, subCount: number, now: number, t: Thresholds): Suggestion {
  if (s.totalWatches === 0) return 'never'
  if (s.lastWatchedAt !== null && s.lastWatchedAt < now - t.staleDays * DAY) return 'stale'
  if (s.watches365d >= 1 && s.watches365d <= t.rareMax) return 'rare'
  if (
    s.watches90d >= t.frequent90d ||
    (s.watches365d > 0 && s.rank365d <= Math.ceil(subCount * t.frequentTopRatio))
  ) {
    return 'frequent'
  }
  return 'neutral'
}

export type SortMode = 'suggestion' | 'name' | 'most'

const GROUP_ORDER: Record<Suggestion, number> = {
  never: 0,
  stale: 1,
  inactive: 2,
  rare: 3,
  neutral: 4,
  frequent: 5,
}

const byTitle = (a: ChannelReport, b: ChannelReport): number => a.title.localeCompare(b.title, 'ko')

export function sortChannels(
  channels: ChannelReport[],
  mode: SortMode = 'suggestion',
): ChannelReport[] {
  const out = [...channels]
  if (mode === 'name') return out.sort(byTitle)
  if (mode === 'most') {
    return out.sort((a, b) => b.stats.totalWatches - a.stats.totalWatches || byTitle(a, b))
  }
  return out.sort((a, b) => {
    const g = GROUP_ORDER[a.suggestion] - GROUP_ORDER[b.suggestion]
    if (g !== 0) return g
    const la = a.stats.lastWatchedAt
    const lb = b.stats.lastWatchedAt
    if (la !== lb) {
      if (la === null) return -1
      if (lb === null) return 1
      return la - lb
    }
    return byTitle(a, b)
  })
}
