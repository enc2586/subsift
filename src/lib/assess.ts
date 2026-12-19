// Keep / unsubscribe recommendation with its reasons. Pure: no DOM, no IndexedDB.
//
// Each reason adds or subtracts points; the sum decides the verdict. The reasons carry the
// numbers they are based on so the user can judge them, not just the conclusion.

import { DAY, DEFAULT_THRESHOLDS, INACTIVE_DAYS } from './stats'
import type { Thresholds } from './stats'
import type { ChannelActivity, ChannelReport, MonthlyHistory } from './types'
import { MONTH_DAYS, pct } from './format'
import { KO } from './i18n/core'
import type { I18n, MessageKey } from './i18n/core'

export type Verdict = 'keep' | 'unsub' | 'hold'

const VERDICT_KEY = {
  keep: 'verdict.keep',
  unsub: 'verdict.unsub',
  hold: 'verdict.hold',
} as const satisfies Record<Verdict, MessageKey>

/** Where the verdict stands alone (card, detail), it says that it is a recommendation. */
export const RECOMMEND_KEY = {
  keep: 'card.recommendKeep',
  unsub: 'card.recommendUnsub',
  hold: VERDICT_KEY.hold,
} as const satisfies Record<Verdict, MessageKey>

/**
 * Where a reason comes from: the person's own watch history (Takeout) or channel data from the
 * YouTube API. API reasons never carry points (docs/POLICY.md): they are shown as reference only.
 */
export type ReasonSource = 'takeout' | 'api'

export interface Reason {
  /** Points: > 0 speaks for keeping, < 0 for unsubscribing, 0 = context only. Always 0 for 'api'. */
  points: number
  text: string
  source: ReasonSource
  /** Always shown on the card, above the other reasons. */
  pinned?: boolean
}

/** A run of months, as month keys (`year * 12 + month0`). */
export interface MonthSpan {
  from: number
  to: number
  /** Months within [from, to] that reached PASSION_MIN watches. */
  months: number
}

export type Tone = 'good' | 'bad' | 'neutral'

/** A dramatic fact about one channel, shown as a tile on its card. */
export interface Highlight {
  /** Stable id, e.g. 'drop', 'rank'. */
  key: string
  /** Short tile label. */
  label: string
  /** Big value; short enough for a ~90px tile. */
  value: string
  sub?: string
  /** good = speaks for keeping, bad = for unsubscribing. */
  tone: Tone
  /** Salience; higher = more dramatic. */
  weight: number
}

export interface Assessment {
  verdict: Verdict
  score: number
  /** Strongest first; context-only reasons last. */
  reasons: Reason[]
  /** Busiest month in the history (null when never watched). */
  peak: { month: number; count: number } | null
  /** First to last month with at least PASSION_MIN watches (null when none). */
  passion: MonthSpan | null
  /** Last 365 days vs the 365 days before, as a ratio (null when not comparable). */
  trend: number | null
  /** Tiles worth showing for this channel, most dramatic first (always at least two). */
  highlights: Highlight[]
  /**
   * The stat tiles of the card: 4 or 6, each toned by the side it speaks for, so the numbers
   * themselves show what argues for keeping and what for unsubscribing.
   */
  tiles: Highlight[]
}

/** "열심히 본 달": at least this many watches in a calendar month (about once a week). */
export const PASSION_MIN = 4
/** Score at or above → keep; at or below the negative → unsubscribe. */
export const VERDICT_CUT = 2

function monthKeyOf(t: number, tzOffsetMinutes = 0): number {
  const d = new Date(t + tzOffsetMinutes * 60_000)
  return d.getUTCFullYear() * 12 + d.getUTCMonth()
}

export function peakOf(h: MonthlyHistory | undefined): Assessment['peak'] {
  if (!h) return null
  let best = -1
  for (let i = 0; i < h.counts.length; i++) {
    if (h.counts[i] > 0 && (best < 0 || h.counts[i] >= h.counts[best])) best = i
  }
  return best < 0 ? null : { month: h.start + best, count: h.counts[best] }
}

export function passionOf(h: MonthlyHistory | undefined, min = PASSION_MIN): MonthSpan | null {
  if (!h) return null
  let from = -1
  let to = -1
  let months = 0
  h.counts.forEach((c, i) => {
    if (c < min) return
    if (from < 0) from = i
    to = i
    months++
  })
  return from < 0 ? null : { from: h.start + from, to: h.start + to, months }
}

/** Calendar-year totals from the monthly history, oldest first. */
export function yearlyOf(h: MonthlyHistory): { year: number; count: number; sec?: number }[] {
  const out: { year: number; count: number; sec?: number }[] = []
  h.counts.forEach((c, i) => {
    const year = Math.floor((h.start + i) / 12)
    let row = out.at(-1)
    if (!row || row.year !== year) {
      row = { year, count: 0, ...(h.sec ? { sec: 0 } : {}) }
      out.push(row)
    }
    row.count += c
    if (h.sec && row.sec !== undefined) row.sec += h.sec[i]
  })
  return out
}

export function assess(
  r: ChannelReport,
  now: number,
  t: Thresholds = DEFAULT_THRESHOLDS,
  subCount = 0,
  tzOffsetMinutes = 0,
  l: I18n = KO,
): Assessment {
  const s = r.stats
  const a = r.activity
  const { t: tr, relative: relativeKo } = l
  const reasons: Reason[] = []
  const add = (points: number, text: string) => reasons.push({ points, text, source: 'takeout' })
  /** Channel data from the YouTube API: shown for reference, never scored (docs/POLICY.md). */
  const note = (text: string, pinned?: boolean) =>
    reasons.push({ points: 0, text, source: 'api', ...(pinned ? { pinned } : {}) })

  const peak = peakOf(s.history)
  const passion = passionOf(s.history)
  const prev = s.watchesPrev365d
  const trend = prev !== undefined && prev > 0 ? s.watches365d / prev : null
  const nowMonth = monthKeyOf(now, tzOffsetMinutes)

  if (s.totalWatches === 0) {
    add(-4, tr('assess.noWatches'))
  } else if (s.lastWatchedAt !== null && s.lastWatchedAt < now - t.staleDays * DAY) {
    add(-3, tr('assess.lastWatched', { ago: relativeKo(s.lastWatchedAt, now) }))
  } else {
    if (s.watches90d >= t.frequent90d) {
      add(2, tr('assess.watches90d', { n: s.watches90d }))
    } else if (s.watches90d === 0) {
      add(-1, tr('assess.none90d'))
    }
    if (s.watches365d >= 1 && s.watches365d <= t.rareMax) {
      add(-1, tr('assess.rare365d', { n: s.watches365d }))
    }
    const top = subCount > 0 ? Math.ceil(subCount * t.frequentTopRatio) : 0
    if (s.watches365d > 0 && top > 0 && s.rank365d <= top) {
      add(
        2,
        tr('assess.rank', { subs: subCount, rank: s.rank365d, pct: pct(s.rank365d / subCount) }),
      )
    }
    if (s.lastWatchedAt !== null && s.lastWatchedAt >= now - 30 * DAY && s.watches90d > 1) {
      add(1, tr('assess.lastWatched', { ago: relativeKo(s.lastWatchedAt, now) }))
    }
  }

  // Trend: last 365 days vs the year before.
  if (prev !== undefined && s.totalWatches > 0) {
    if (prev >= 6 && s.watches365d <= prev * 0.3) {
      const drop = Math.round((1 - s.watches365d / prev) * 100)
      add(-1, tr('assess.drop', { drop, prev, cur: s.watches365d }))
    } else if (s.watches365d >= 6 && s.watches365d >= prev * 1.5) {
      add(1, tr('assess.rise', { prev, cur: s.watches365d }))
    }
  }

  // Passion: when did I last watch it about weekly?
  if (passion) {
    const ago = nowMonth - passion.to
    if (ago <= 1) {
      add(
        1,
        tr(ago === 0 ? 'assess.passionThisMonth' : 'assess.passionLastMonth', {
          min: PASSION_MIN,
        }),
      )
    } else if (ago >= 12) {
      add(-1, tr('assess.passionEnded', { month: l.month(passion.to), n: Math.floor(ago / 12) }))
    }
  }

  if (s.activeDays365d !== undefined && s.activeDays365d >= 12) {
    add(1, tr('assess.activeDays', { n: s.activeDays365d }))
  }
  if (s.watchTime365dSec !== undefined && s.watchTime365dSec >= 3600) {
    add(1, tr('assess.watchTime', { time: l.duration(s.watchTime365dSec) }))
  }

  // The channel side (YouTube API): reference lines only, no points.
  if (r.gone) {
    // Nothing left to watch: the verdict below is unsubscribe whatever the score says.
    note(tr('assess.gone'), true)
  } else if (a) {
    const inactive = a.lastUploadAt === null || a.lastUploadAt < a.asOf - INACTIVE_DAYS * DAY
    if (a.lastUploadAt === null) note(tr('assess.noVideos'), true)
    else if (inactive) note(tr('assess.lastUpload', { ago: relativeKo(a.lastUploadAt, a.asOf) }))
    if (!inactive && a.recentTotal !== undefined && a.recentTotal >= 3) {
      const w = a.recentWatched ?? 0
      if (w === 0) note(tr('assess.recentNone', { n: a.recentTotal }))
      else if (w >= 2) note(tr('assess.recentSome', { total: a.recentTotal, n: w }))
    }
  }

  if (s.totalWatches >= 5 && s.shortsRatio >= 0.8)
    add(0, tr('assess.shorts', { pct: pct(s.shortsRatio) }))

  const score = reasons.reduce((n, x) => (x.source === 'api' ? n : n + x.points), 0)
  const verdict: Verdict = r.gone
    ? 'unsub'
    : score >= VERDICT_CUT
      ? 'keep'
      : score <= -VERDICT_CUT
        ? 'unsub'
        : 'hold'
  // Strongest first; within the same strength, the side of the verdict first; reference lines from
  // the API last.
  const side = verdict === 'keep' ? 1 : verdict === 'unsub' ? -1 : 0
  reasons.sort(
    (x, y) =>
      Number(x.source === 'api') - Number(y.source === 'api') ||
      Math.abs(y.points) - Math.abs(x.points) ||
      Number(Math.sign(y.points) === side) - Number(Math.sign(x.points) === side),
  )
  const highlights = highlightsOf(r, now, t, subCount, nowMonth, peak, passion, trend, l)
  const tiles = tilesOf(r, now, t, highlights, l)
  return { verdict, score, reasons, peak, passion, trend, highlights, tiles }
}

/**
 * The card's stat tiles. The three basic numbers come first and carry the same tone as the
 * reasons about them (so the score's plus and minus points are visible on the numbers), then the
 * channel's most dramatic highlights, then plain totals. 6 tiles when there is enough to say, else 4.
 */
function tilesOf(
  r: ChannelReport,
  now: number,
  t: Thresholds,
  highlights: Highlight[],
  l: I18n,
): Highlight[] {
  const s = r.stats
  const a = r.activity
  const { t: tr, relative: relativeKo } = l
  const times = (n: number) => tr('unit.watches', { n })
  const timeOf = (sec: number | undefined) => (sec ? l.shortDuration(sec) : undefined)
  const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ') || undefined
  const tile = (h: Omit<Highlight, 'weight'>): Highlight => ({ ...h, weight: 0 })
  const tileOf = (key: string, label: string, value: string, tone: Tone, sub?: string) =>
    tile({ key, label, value, tone, ...(sub ? { sub } : {}) })

  const out: Highlight[] = []
  const stale = s.lastWatchedAt !== null && s.lastWatchedAt < now - t.staleDays * DAY
  const seen = s.totalWatches > 0

  out.push(
    tileOf(
      '90d',
      tr('tile.90d'),
      times(s.watches90d),
      s.watches90d >= t.frequent90d
        ? 'good'
        : s.watches90d === 0 && seen && !stale
          ? 'bad'
          : 'neutral',
      timeOf(s.watchTime90dSec),
    ),
  )
  const rare = s.watches365d <= t.rareMax
  const busy =
    (s.activeDays365d ?? 0) >= 12 ||
    (s.watchTime365dSec !== undefined && s.watchTime365dSec >= 3600)
  out.push(
    tileOf(
      '365d',
      tr('tile.365d'),
      times(s.watches365d),
      seen && rare ? 'bad' : busy ? 'good' : 'neutral',
      join(
        s.activeDays365d !== undefined && s.activeDays365d > 0
          ? tr('unit.days', { n: s.activeDays365d })
          : undefined,
        timeOf(s.watchTime365dSec),
      ),
    ),
  )
  const recent = s.lastWatchedAt !== null && s.lastWatchedAt >= now - 30 * DAY && s.watches90d > 1
  out.push(
    tileOf(
      'last',
      tr('tile.last'),
      s.lastWatchedAt === null ? tr('tile.never') : relativeKo(s.lastWatchedAt, now),
      !seen || stale ? 'bad' : recent ? 'good' : 'neutral',
      a
        ? a.lastUploadAt === null
          ? tr('tile.noUploads')
          : tr('tile.uploaded', { ago: relativeKo(a.lastUploadAt, a.asOf) })
        : undefined,
    ),
  )

  // Fallbacks are the plain year / total tiles; the first three already cover those.
  const rest = highlights.filter((h) => h.key !== 'year' && h.key !== 'total' && h.key !== 'never')
  const want = rest.length >= 3 ? 6 : 4
  for (const h of rest) if (out.length < want) out.push(h)
  if (out.length < want) {
    out.push(
      tileOf(
        'all',
        tr('tile.all'),
        times(s.totalWatches),
        seen ? 'neutral' : 'bad',
        timeOf(s.watchTimeSec),
      ),
    )
  }
  return out
}

/** Consecutive months with at least `min` watches, ending this month or last month. */
export function passionStreak(
  h: MonthlyHistory | undefined,
  nowMonth: number,
  min = PASSION_MIN,
): number {
  if (!h) return 0
  const at = (k: number) => h.counts[k - h.start] ?? 0
  // The running month is still incomplete: it extends a streak but never breaks one.
  let k = at(nowMonth) >= min ? nowMonth : nowMonth - 1
  let n = 0
  while (k >= h.start && at(k) >= min) {
    n++
    k--
  }
  return n
}

function highlightsOf(
  r: ChannelReport,
  now: number,
  t: Thresholds,
  subCount: number,
  nowMonth: number,
  peak: Assessment['peak'],
  passion: MonthSpan | null,
  trend: number | null,
  l: I18n,
): Highlight[] {
  const s = r.stats
  const a = r.activity
  const prev = s.watchesPrev365d
  const out: Highlight[] = []
  const add = (h: Highlight) => out.push(h)
  const { t: tr, relative: relativeKo } = l
  const times = (n: number) => tr('unit.watches', { n })
  const timeOf = (sec: number | undefined) => (sec ? l.shortDuration(sec) : undefined)
  let change = false

  if (s.totalWatches === 0) {
    add({
      key: 'never',
      label: tr('hl.never'),
      value: times(0),
      sub: tr('hl.neverSub'),
      tone: 'bad',
      weight: 100,
    })
  }

  if (prev !== undefined && trend !== null && s.totalWatches > 0) {
    const sub = tr('hl.trendSub', { prev, cur: s.watches365d })
    if (prev >= 6 && s.watches365d <= prev * 0.3) {
      const d = Math.round((1 - s.watches365d / prev) * 100)
      change = true
      add({
        key: 'drop',
        label: tr('hl.trend'),
        value: `↓${d}%`,
        sub,
        tone: 'bad',
        weight: 70 + d / 5,
      })
    } else if (s.watches365d >= 6 && s.watches365d >= prev * 1.5) {
      const d = Math.min(999, Math.round((trend - 1) * 100))
      change = true
      add({
        key: 'rise',
        label: tr('hl.trend'),
        value: `↑${d}%`,
        sub,
        tone: 'good',
        weight: 60,
      })
    }
  }

  if (subCount > 0 && s.watches365d > 0 && s.rank365d >= 1) {
    const top = Math.ceil(subCount * t.frequentTopRatio)
    if (s.rank365d <= 3 || s.rank365d <= top) {
      add({
        key: 'rank',
        label: tr('hl.rank'),
        value: tr('hl.rankValue', { n: s.rank365d }),
        sub: tr('hl.rankSub', { pct: pct(s.rank365d / subCount) }),
        tone: 'good',
        weight: s.rank365d <= 3 ? 95 - s.rank365d : 55,
      })
    }
  }

  if (s.share365d >= 0.03) {
    add({
      key: 'share',
      label: tr('hl.share'),
      value: pct(s.share365d),
      sub: tr('hl.shareSub'),
      tone: 'good',
      weight: Math.min(80, 50 + s.share365d * 100),
    })
  }

  if (passion) {
    const streak = passionStreak(s.history, nowMonth)
    const ago = nowMonth - passion.to
    if (streak >= 2) {
      add({
        key: 'passion',
        label: tr('hl.passion'),
        value: tr('hl.passionValue', { n: streak }),
        sub: tr('hl.passionSub', { min: PASSION_MIN }),
        tone: 'good',
        weight: 62 + Math.min(streak, 12),
      })
    } else if (ago >= 12) {
      add({
        key: 'passion-ended',
        label: tr('hl.passionEnded'),
        value:
          ago >= 24
            ? tr('time.yearsAgo', { n: Math.floor(ago / 12) })
            : tr('time.monthsAgo', { n: ago }),
        sub: l.month(passion.to),
        tone: 'bad',
        weight: 68 + Math.min(ago, 48) / 6,
      })
    }
  }

  // Channel data from the YouTube API: shown as plain facts, never toned for a side (docs/POLICY.md).
  if (a) {
    const inactive = a.lastUploadAt === null || a.lastUploadAt < a.asOf - INACTIVE_DAYS * DAY
    if (a.lastUploadAt === null) {
      add({
        key: 'inactive',
        label: tr('hl.uploads'),
        value: tr('hl.uploadsNone'),
        tone: 'neutral',
        weight: 90,
      })
    } else if (inactive) {
      const days = (a.asOf - a.lastUploadAt) / DAY
      const years = Math.floor(days / 365)
      add({
        key: 'inactive',
        label: tr('hl.uploads'),
        value:
          years >= 1
            ? tr('hl.uploadsYears', { n: years })
            : tr('hl.uploadsMonths', { n: Math.max(1, Math.floor(days / 30)) }),
        sub: tr('hl.uploadsLast', { ago: relativeKo(a.lastUploadAt, a.asOf) }),
        tone: 'neutral',
        weight: 88 + Math.min(years, 5),
      })
    } else if (a.recentTotal !== undefined && a.recentTotal >= 3) {
      const w = a.recentWatched ?? 0
      if (w === 0 || w >= 3) {
        add({
          key: 'recent-uploads',
          label: tr('hl.recent'),
          value: tr('hl.recentValue', { w, total: a.recentTotal }),
          sub: tr('hl.recentSub'),
          tone: 'neutral',
          weight: w === 0 ? 75 : 50,
        })
      }
    }
  }

  if (peak && peak.count >= PASSION_MIN && peak.month !== nowMonth) {
    const dup = passion !== null && peak.month === passion.to && nowMonth - passion.to >= 12
    if (!dup) {
      add({
        key: 'peak',
        label: tr('hl.peak'),
        value: l.monthShort(peak.month),
        sub: times(peak.count),
        tone: 'neutral',
        weight: 30,
      })
    }
  }

  if (s.totalWatches >= 5 && s.shortsRatio >= 0.8) {
    add({
      key: 'shorts',
      label: tr('hl.shorts'),
      value: pct(s.shortsRatio),
      sub: tr('hl.shortsSub'),
      tone: 'neutral',
      weight: 25,
    })
  }

  if (s.watchTimeSec !== undefined && s.watchTimeSec >= 20 * 3600) {
    add({
      key: 'watch-time',
      label: tr('hl.watchTime'),
      value: l.shortDuration(s.watchTimeSec),
      sub: times(s.totalWatches),
      tone: 'good',
      weight: 35,
    })
  }

  if (s.firstWatchedAt !== null && s.firstWatchedAt <= now - 4 * 365 * DAY && s.watches90d > 0) {
    add({
      key: 'tenure',
      label: tr('hl.tenure'),
      value: tr('hl.tenureValue', { n: Math.floor((now - s.firstWatchedAt) / (365 * DAY)) }),
      sub: tr('hl.tenureSub'),
      tone: 'good',
      weight: 40,
    })
  }

  // Fallbacks, so there are always at least two.
  if (!change) {
    const sub = timeOf(s.watchTime365dSec)
    add({
      key: 'year',
      label: tr('hl.year'),
      value: times(s.watches365d),
      ...(sub ? { sub } : {}),
      tone: 'neutral',
      weight: 10,
    })
  }
  if (s.totalWatches > 0) {
    const sub = timeOf(s.watchTimeSec)
    add({
      key: 'total',
      label: tr('hl.total'),
      value: times(s.totalWatches),
      ...(sub ? { sub } : {}),
      tone: 'neutral',
      weight: 8,
    })
  }
  return out.sort((x, y) => y.weight - x.weight)
}

/** Months without an upload before the card warns that the channel has gone quiet. */
const DORMANT_MONTHS = 3

/**
 * Warning about the channel itself: YouTube no longer has it (`gone`), or (hosted lookups) no
 * public videos at all, or no upload for DORMANT_MONTHS or more. Null when the channel is active or
 * its activity is unknown.
 */
export function dormancyAlert(
  a: ChannelActivity | undefined,
  l: I18n = KO,
  gone = false,
): string | null {
  if (gone) return l.t('assess.goneAlert')
  if (!a) return null
  if (a.lastUploadAt === null || a.videoCount === 0) return l.t('assess.dormantNoVideos')
  const days = Math.floor((a.asOf - a.lastUploadAt) / DAY)
  if (days / MONTH_DAYS < DORMANT_MONTHS) return null
  return l.t('assess.dormantLastUpload', { ago: l.relative(a.lastUploadAt, a.asOf) })
}
