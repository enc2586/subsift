import { describe, expect, it } from 'vitest'
import { computeInsights } from '../src/lib/insights'
import type { WatchEvent } from '../src/lib/types'

const H = 3_600_000
const DAY = 24 * H
// Monday 2024-06-03 00:00 UTC
const MON = Date.UTC(2024, 5, 3)

const cid = (c: string) => `UC${c.repeat(22)}`
const ev = (t: number, ch: string, videoId: string | null, extra: Partial<WatchEvent> = {}) => ({
  videoId,
  channelId: cid(ch),
  watchedAt: t,
  isShorts: false,
  title: `video ${videoId}`,
  ...extra,
})
const subs = [{ channelId: cid('A'), title: '구독 A' }]

describe('computeInsights', () => {
  it('returns null without events', () => {
    expect(computeInsights([], subs)).toBeNull()
  })

  it('counts totals, rewatches, subscribed share and channel names', () => {
    const r = computeInsights(
      [
        ev(MON + 10 * H, 'A', 'v1'),
        ev(MON + 11 * H, 'A', 'v1'),
        ev(MON + 12 * H, 'B', 'v2', { channelTitle: '옛 이름' }),
        ev(MON + 2 * DAY, 'B', 'v3', { channelTitle: '새 이름' }),
        ev(MON + 2 * DAY + H, 'B', null),
      ],
      subs,
    )!
    expect(r).toMatchObject({
      watches: 5,
      uniqueVideos: 3,
      rewatches: 1,
      channels: 2,
      days: 3,
      activeDays: 2,
      subscribedShare: 2 / 5,
    })
    // Latest name wins; subscription title is the fallback.
    expect(r.topChannels365d.map((c) => [c.title, c.watches, c.subscribed])).toEqual([
      ['새 이름', 3, false],
      ['구독 A', 2, true],
    ])
    expect(r.unsubscribedTop365d.map((c) => c.title)).toEqual(['새 이름'])
    expect(r.topVideos).toEqual([
      { videoId: 'v1', title: 'video v1', channelTitle: '구독 A', watches: 2 },
    ])
  })

  it('uses local time for the heatmap, late night and weekends', () => {
    // 15:30 UTC Monday = 00:30 KST Tuesday
    const r = computeInsights([ev(MON + 15.5 * H, 'A', 'v1')], subs, { tzOffsetMinutes: 540 })!
    expect(r.heatmap[1][0]).toBe(1)
    expect(r.byWeekday[1]).toBe(1)
    expect(r.byHour[0]).toBe(1)
    expect(r.lateNightShare).toBe(1)
    expect(r.weekendShare).toBe(0)
    const sat = computeInsights([ev(MON + 5 * DAY + 12 * H, 'A', 'v1')], subs)!
    expect(sat.weekendShare).toBe(1)
    expect(sat.heatmap[5][12]).toBe(1)
  })

  it('fills months without watches and counts new channels per month', () => {
    const jan = Date.UTC(2024, 0, 10)
    const r = computeInsights(
      [ev(jan, 'A', 'a'), ev(Date.UTC(2024, 2, 5), 'A', 'b'), ev(Date.UTC(2024, 2, 6), 'B', 'c')],
      subs,
    )!
    expect(r.monthly).toEqual([
      { month: '2024-01', watches: 1, subscribedWatches: 1, channels: 1, newChannels: 1 },
      { month: '2024-02', watches: 0, subscribedWatches: 0, channels: 0, newChannels: 0 },
      { month: '2024-03', watches: 2, subscribedWatches: 1, channels: 2, newChannels: 1 },
    ])
  })

  it('finds streaks, the busiest day and sessions', () => {
    const events = [
      // day 0: a 12-video binge, 5 minutes apart
      ...Array.from({ length: 12 }, (_, i) => ev(MON + 20 * H + i * 5 * 60_000, 'A', `b${i}`)),
      // day 1 and day 2: one video each
      ev(MON + DAY + 9 * H, 'A', 'x'),
      ev(MON + 2 * DAY + 9 * H, 'A', 'y'),
      // gap, then day 5
      ev(MON + 5 * DAY + 9 * H, 'A', 'z'),
    ]
    const r = computeInsights(events, subs)!
    expect(r.longestStreak).toEqual({ days: 3, endDay: '2024-06-05' })
    expect(r.currentStreak).toBe(1)
    expect(r.busiestDay).toEqual({ day: '2024-06-03', watches: 12 })
    expect(r.sessions).toMatchObject({ count: 4, binges: 1, avgVideos: 15 / 4, medianMinutes: 0 })
    expect(r.sessions.longest).toEqual({
      start: MON + 20 * H,
      end: MON + 20 * H + 55 * 60_000,
      videos: 12,
    })
  })

  it('counts Shorts and long-form separately, using durations for watch time', () => {
    const r = computeInsights(
      [ev(MON, 'A', 'short'), ev(MON + H, 'A', 'long'), ev(MON + 2 * H, 'B', 'unknown')],
      subs,
      { videoDurations: { short: 30, long: 1200 } },
    )!
    expect(r.durations).toEqual({
      coverage: 2 / 3,
      watchSec365d: 1230,
    })
    expect(r.formats).toEqual({ all: { short: 1, long: 1 }, last365d: { short: 1, long: 1 } })
    expect(r.formatsByMonth).toEqual([{ short: 1, long: 1 }])
    expect(computeInsights([ev(MON, 'A', 'x')], subs)!.durations).toBeUndefined()
  })

  it('keeps the top lists to the last 365 days', () => {
    const r = computeInsights(
      [ev(MON - 400 * DAY, 'B', 'old'), ev(MON - 399 * DAY, 'B', 'old2'), ev(MON, 'A', 'new')],
      subs,
    )!
    expect(r.topChannels365d.map((c) => c.channelId)).toEqual([cid('A')])
    expect(r.top10Share365d).toBe(1)
    expect(r.newChannels90d).toBe(1)
  })
})
