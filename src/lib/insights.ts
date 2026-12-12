/**
 * "내 시청 통계": viewer-level statistics over the whole watch history (all channels, not only
 * subscribed ones). Pure: no DOM or IndexedDB, so it is tested in Node.
 */
import { formatOf } from './format-split'
import type { FormatCounts, WatchEvent } from './types'

const DAY = 86_400_000
const MIN = 60_000

/** A new session starts after this long without a watch. */
export const SESSION_GAP_MS = 30 * MIN
/** Local hours counted as late night: 0:00–4:59. */
export const LATE_NIGHT_END_HOUR = 5

export interface InsightsOptions {
  /** Minutes east of UTC for hour/weekday/day boundaries (KST = 540). */
  tzOffsetMinutes?: number
  /** Video length in seconds (server analysis; subscribed channels only). */
  videoDurations?: Record<string, number | null>
  /** How many entries the top lists keep (default 10). */
  topN?: number
}

export interface ChannelCount {
  channelId: string
  /** Latest channel name in the history, else the subscription title, else null. */
  title: string | null
  watches: number
  subscribed: boolean
}

export interface MonthRow {
  /** "YYYY-MM" in local time. */
  month: string
  watches: number
  subscribedWatches: number
  /** Distinct channels watched that month. */
  channels: number
  /** Channels watched for the first time in the history that month. */
  newChannels: number
}

export interface Session {
  start: number
  end: number
  videos: number
}

export interface Insights {
  /** Kept watch events (all channels). */
  watches: number
  firstAt: number
  lastAt: number
  /** Calendar days from the first to the last watch (local), inclusive. */
  days: number
  /** Days with at least one watch. */
  activeDays: number
  /** Distinct videos (events without a video id are ignored). */
  uniqueVideos: number
  /** Watches of a video already watched before. */
  rewatches: number
  channels: number
  /** Watches counted separately as Shorts and long-form (all history / last 365 days). */
  formats: { all: FormatCounts; last365d: FormatCounts }
  /** All watches in the last 365 days. */
  watches365d: number
  /** Same, per month, aligned with `monthly`. */
  formatsByMonth: FormatCounts[]
  /** 0..1, watches from currently subscribed channels. */
  subscribedShare: number

  /** [weekday 0=Mon..6=Sun][hour 0..23], local time. */
  heatmap: number[][]
  /** 24 numbers. */
  byHour: number[]
  /** 7 numbers, Monday first. */
  byWeekday: number[]
  /** 0..1, watches between 0:00 and LATE_NIGHT_END_HOUR. */
  lateNightShare: number
  /** 0..1, watches on Saturday and Sunday. */
  weekendShare: number

  monthly: MonthRow[]
  busiestDay: { day: string; watches: number } | null
  /** Longest run of consecutive active days, and the local day it ended. */
  longestStreak: { days: number; endDay: string } | null
  /** Active days in a row ending on the last day of the history. */
  currentStreak: number

  sessions: {
    count: number
    /** Mean videos per session. */
    avgVideos: number
    /** Median minutes from the first to the last watch of a session (0 for single videos). */
    medianMinutes: number
    /** Sessions with at least 10 videos. */
    binges: number
    longest: Session | null
  }

  /** 0..1, share of the last-365-day watches that went to the top 10 channels. */
  top10Share365d: number
  /** Last 365 days, most watched first. */
  topChannels365d: ChannelCount[]
  /** Last 365 days, not subscribed, at least 3 watches. */
  unsubscribedTop365d: ChannelCount[]
  /** Channels first watched in the last 90 days. */
  newChannels90d: number
  /** Most re-watched videos (at least 2 watches). */
  topVideos: { videoId: string; title: string; channelTitle: string | null; watches: number }[]

  /** Present when video durations are known (server analysis with an API key). */
  durations?: {
    /** 0..1, watches with a known length among all watches. */
    coverage: number
    /** Sum of lengths of watches with a known length in the last 365 days (an upper bound). */
    watchSec365d: number
  }
}

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * Viewer statistics. Returns null when there are no events. Reference time for "last 365 days"
 * is the latest watch (like computeStats).
 */
export function computeInsights(
  events: readonly WatchEvent[],
  subscriptions: readonly { channelId: string; title: string }[],
  opts: InsightsOptions = {},
): Insights | null {
  if (events.length === 0) return null
  const tzMs = (opts.tzOffsetMinutes ?? 0) * MIN
  const topN = opts.topN ?? 10
  const durations = opts.videoDurations
  const subs = new Map(subscriptions.map((s) => [s.channelId, s.title]))

  const sorted = [...events].sort((a, b) => a.watchedAt - b.watchedAt)
  const firstAt = sorted[0].watchedAt
  const lastAt = sorted[sorted.length - 1].watchedAt
  const dayNum = (t: number) => Math.floor((t + tzMs) / DAY)
  const local = (t: number) => new Date(t + tzMs)
  const monthKey = (t: number) => {
    const d = local(t)
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
  }
  const dayKey = (n: number) => {
    const d = new Date(n * DAY)
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
  }

  const heatmap = Array.from({ length: 7 }, () => new Array<number>(24).fill(0))
  const perDay = new Map<number, number>()
  const seenVideos = new Map<string, number>()
  const videoInfo = new Map<string, { title: string; channelId: string }>()
  const channelFirst = new Map<string, number>()
  const channelTitle = new Map<string, string>()
  let rewatches = 0
  let subscribedWatches = 0
  let lateNight = 0
  let weekend = 0

  // Monthly rows from the first to the last month, without gaps.
  const months: MonthRow[] = []
  const monthIndex = new Map<string, number>()
  {
    const d = local(firstAt)
    let y = d.getUTCFullYear()
    let m = d.getUTCMonth()
    const last = monthKey(lastAt)
    for (;;) {
      const key = `${y}-${pad(m + 1)}`
      monthIndex.set(key, months.length)
      months.push({ month: key, watches: 0, subscribedWatches: 0, channels: 0, newChannels: 0 })
      if (key === last) break
      m++
      if (m === 12) {
        m = 0
        y++
      }
    }
  }
  const monthChannels = months.map(() => new Set<string>())
  const formatsByMonth: FormatCounts[] = months.map(() => ({ short: 0, long: 0 }))
  const formats = { all: { short: 0, long: 0 }, last365d: { short: 0, long: 0 } }

  const since365 = lastAt - 365 * DAY
  const since90 = lastAt - 90 * DAY
  const count365 = new Map<string, number>()
  let watches365 = 0
  let known = 0
  let watchSec365d = 0

  for (const e of sorted) {
    const d = local(e.watchedAt)
    const wd = (d.getUTCDay() + 6) % 7
    const h = d.getUTCHours()
    heatmap[wd][h]++
    if (h < LATE_NIGHT_END_HOUR) lateNight++
    if (wd >= 5) weekend++
    const dn = dayNum(e.watchedAt)
    perDay.set(dn, (perDay.get(dn) ?? 0) + 1)

    const subscribed = subs.has(e.channelId)
    if (subscribed) subscribedWatches++
    if (e.channelTitle) channelTitle.set(e.channelId, e.channelTitle) // sorted: latest wins

    const mi = monthIndex.get(monthKey(e.watchedAt))!
    const row = months[mi]
    row.watches++
    if (subscribed) row.subscribedWatches++
    monthChannels[mi].add(e.channelId)
    if (!channelFirst.has(e.channelId)) {
      channelFirst.set(e.channelId, e.watchedAt)
      row.newChannels++
    }

    if (e.videoId) {
      const n = (seenVideos.get(e.videoId) ?? 0) + 1
      seenVideos.set(e.videoId, n)
      if (n > 1) rewatches++
      videoInfo.set(e.videoId, { title: e.title, channelId: e.channelId })
      const len = durations?.[e.videoId]
      if (typeof len === 'number') {
        known++
        if (e.watchedAt > since365) watchSec365d += len
      }
    }

    const format = formatOf(e, e.videoId ? durations?.[e.videoId] : undefined)
    if (format !== 'unknown') {
      formats.all[format]++
      formatsByMonth[mi][format]++
      if (e.watchedAt > since365) formats.last365d[format]++
    }

    if (e.watchedAt > since365) {
      watches365++
      count365.set(e.channelId, (count365.get(e.channelId) ?? 0) + 1)
    }
  }
  months.forEach((r, i) => (r.channels = monthChannels[i].size))

  const titleOf = (id: string) => channelTitle.get(id) ?? subs.get(id) ?? null
  const ranked365 = [...count365.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([channelId, watches]): ChannelCount => ({
      channelId,
      title: titleOf(channelId),
      watches,
      subscribed: subs.has(channelId),
    }))
  const top10 = ranked365.slice(0, 10).reduce((s, c) => s + c.watches, 0)

  // Busiest day and streaks.
  let busiestDay: Insights['busiestDay'] = null
  for (const [dn, n] of perDay) {
    if (!busiestDay || n > busiestDay.watches) busiestDay = { day: dayKey(dn), watches: n }
  }
  const activeDayNums = [...perDay.keys()].sort((a, b) => a - b)
  let longestStreak: Insights['longestStreak'] = null
  let run = 0
  for (let i = 0; i < activeDayNums.length; i++) {
    run = i > 0 && activeDayNums[i] === activeDayNums[i - 1] + 1 ? run + 1 : 1
    if (!longestStreak || run > longestStreak.days) {
      longestStreak = { days: run, endDay: dayKey(activeDayNums[i]) }
    }
  }
  const currentStreak = run

  // Sessions.
  const sessions: Session[] = []
  let cur: Session = { start: firstAt, end: firstAt, videos: 0 }
  for (const e of sorted) {
    if (cur.videos > 0 && e.watchedAt - cur.end > SESSION_GAP_MS) {
      sessions.push(cur)
      cur = { start: e.watchedAt, end: e.watchedAt, videos: 0 }
    }
    cur.end = e.watchedAt
    cur.videos++
  }
  sessions.push(cur)
  const minutes = sessions.map((s) => (s.end - s.start) / MIN).sort((a, b) => a - b)
  const mid = minutes.length >> 1
  const medianMinutes = minutes.length % 2 ? minutes[mid] : (minutes[mid - 1] + minutes[mid]) / 2
  const longest = sessions.reduce<Session | null>(
    (best, s) => (!best || s.videos > best.videos ? s : best),
    null,
  )

  const topVideos = [...seenVideos.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, topN)
    .map(([videoId, watches]) => {
      const info = videoInfo.get(videoId)!
      return { videoId, title: info.title, channelTitle: titleOf(info.channelId), watches }
    })

  const n = sorted.length
  const result: Insights = {
    watches: n,
    firstAt,
    lastAt,
    days: dayNum(lastAt) - dayNum(firstAt) + 1,
    activeDays: perDay.size,
    uniqueVideos: seenVideos.size,
    rewatches,
    channels: channelFirst.size,
    formats,
    watches365d: watches365,
    formatsByMonth,
    subscribedShare: subscribedWatches / n,
    heatmap,
    byHour: Array.from({ length: 24 }, (_, h) => heatmap.reduce((s, row) => s + row[h], 0)),
    byWeekday: heatmap.map((row) => row.reduce((s, x) => s + x, 0)),
    lateNightShare: lateNight / n,
    weekendShare: weekend / n,
    monthly: months,
    busiestDay,
    longestStreak,
    currentStreak,
    sessions: {
      count: sessions.length,
      avgVideos: n / sessions.length,
      medianMinutes,
      binges: sessions.filter((s) => s.videos >= 10).length,
      longest,
    },
    top10Share365d: watches365 ? top10 / watches365 : 0,
    topChannels365d: ranked365.slice(0, topN),
    unsubscribedTop365d: ranked365.filter((c) => !c.subscribed && c.watches >= 3).slice(0, topN),
    newChannels90d: [...channelFirst.values()].filter((t) => t > since90).length,
    topVideos,
  }
  if (durations && known > 0) {
    result.durations = {
      coverage: known / n,
      watchSec365d,
    }
  }
  return result
}
