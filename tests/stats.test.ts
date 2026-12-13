import { describe, expect, it } from 'vitest'
import {
  computeStats,
  DAY,
  DEFAULT_THRESHOLDS,
  sortChannels,
  suggest,
  type Thresholds,
} from '../src/lib/stats'
import type {
  ChannelReport,
  ChannelStats,
  Subscription,
  Suggestion,
  WatchEvent,
} from '../src/lib/types'

/** Fake channel ID: 'UC' + 22 chars. */
const cid = (c: string): string => 'UC' + c.repeat(22)

const sub = (c: string, title: string): Subscription => ({
  channelId: cid(c),
  title,
  url: `https://www.youtube.com/channel/${cid(c)}`,
})

let seq = 0
const ev = (
  c: string,
  watchedAt: number,
  videoId: string | null = null,
  isShorts = false,
): WatchEvent => ({ channelId: cid(c), watchedAt, videoId, isShorts, title: `Video ${seq++}` })

/** 2026-06-15 12:00 UTC (21:00 KST). */
const NOW = Date.UTC(2026, 5, 15, 12)

const zeros = (): number[] => new Array<number>(24).fill(0)

/** Whole-history months: the earliest event (X, NOW-500d) is in Jan 2025 → Jan 2025 … Jun 2026. */
const HIST_START = 2025 * 12
const hist = (at: Record<number, number>): number[] => {
  const out = new Array<number>(18).fill(0)
  for (const [i, v] of Object.entries(at)) out[Number(i)] = v
  return out
}

/*
 * Main fixture. Subscriptions: A B C D E F (6 → top-20% cutoff = ceil(1.2) = 2).
 * X is a non-subscribed channel.
 *
 * A: NOW (vid1), NOW-90d exactly (vid1 again, shorts), NOW-90d-1ms (vid2),
 *    NOW-365d exactly (null id), NOW-365d-1ms (vid3, shorts)
 *    total 5, 90d 2 (NOW, NOW-90d), 365d 4 (all but the last), unique 3, shorts 2/5
 *    months (UTC): NOW → Jun 2026 [23]; NOW-90d = 2026-03-17 → Mar [20] ×2;
 *    NOW-365d = 2025-06-15 → Jun 2025 [11] ×2
 * B: NOW-1d … NOW-6d, ids alternate vidB0/vidB1, first 3 shorts
 *    total 6, 90d 6, 365d 6, unique 2, shorts 3/6, all in Jun 2026 [23]
 * C: no events → never
 * D: NOW-400d → stale, 365d 0
 * E: NOW-100d, -101d, -102d → 90d 0, 365d 3 → rank 3 > 2 → neutral
 *    months: 2026-03-07/06/05 → Mar [20] ×3
 * F: NOW-10d, NOW-20d → 365d 2 → rare
 * X (not subscribed): NOW-5d, NOW-50d, NOW-300d (in 365d), NOW-500d (out)
 *
 * totalWatches365d = A4 + B6 + E3 + F2 + X3 = 18
 * w365: B6 A4 E3 F2 C0 D0 → ranks B1 A2 E3 F4 C5 D5
 */
function mainFixture(): { events: WatchEvent[]; subs: Subscription[] } {
  const events: WatchEvent[] = [
    ev('a', NOW, 'vidA0000001'),
    ev('a', NOW - 90 * DAY, 'vidA0000001', true),
    ev('a', NOW - 90 * DAY - 1, 'vidA0000002'),
    ev('a', NOW - 365 * DAY, null),
    ev('a', NOW - 365 * DAY - 1, 'vidA0000003', true),
    ...[1, 2, 3, 4, 5, 6].map((k) => ev('b', NOW - k * DAY, `vidB000000${k % 2}`, k <= 3)),
    ev('d', NOW - 400 * DAY, 'vidD0000001'),
    ev('e', NOW - 100 * DAY, 'vidE0000001'),
    ev('e', NOW - 101 * DAY, 'vidE0000002'),
    ev('e', NOW - 102 * DAY, 'vidE0000003'),
    ev('f', NOW - 10 * DAY, 'vidF0000001'),
    ev('f', NOW - 20 * DAY, 'vidF0000002'),
    ev('x', NOW - 5 * DAY, 'vidX0000001'),
    ev('x', NOW - 50 * DAY, 'vidX0000002'),
    ev('x', NOW - 300 * DAY, 'vidX0000003'),
    ev('x', NOW - 500 * DAY, 'vidX0000004'),
  ]
  // Deterministic shuffle so the input is not sorted.
  const shuffled = events
    .map((e, i) => ({ e, k: (i * 7919) % 23 }))
    .sort((p, q) => p.k - q.k)
    .map((p) => p.e)
  const subs = [
    sub('a', 'Alpha'),
    sub('b', 'Bravo'),
    sub('c', 'Charlie'),
    sub('d', 'Delta'),
    sub('e', 'Echo'),
    sub('f', 'Foxtrot'),
  ]
  return { events: shuffled, subs }
}

function byId(channels: ChannelReport[], c: string): ChannelReport {
  const r = channels.find((ch) => ch.channelId === cid(c))
  if (!r) throw new Error(`missing ${c}`)
  return r
}

describe('computeStats', () => {
  const { events, subs } = mainFixture()
  const res = computeStats(events, subs)

  it('computes now, firstAt and the 365d denominator over all events', () => {
    expect(res.now).toBe(NOW)
    expect(res.firstAt).toBe(NOW - 500 * DAY) // X's oldest event
    expect(res.totalWatches365d).toBe(18)
    expect(res.channels).toHaveLength(6)
  })

  it('channel A: window boundaries, repeats, null ids, shorts, months', () => {
    const a = byId(res.channels, 'a')
    expect(a.title).toBe('Alpha')
    expect(a.url).toBe(`https://www.youtube.com/channel/${cid('a')}`)
    const m = zeros()
    m[11] = 2
    m[20] = 2
    m[23] = 1
    expect(a.stats).toEqual<ChannelStats>({
      totalWatches: 5,
      watches90d: 2,
      watches365d: 4,
      uniqueVideos: 3,
      lastWatchedAt: NOW,
      firstWatchedAt: NOW - 365 * DAY - 1,
      share365d: 4 / 18,
      rank365d: 2,
      monthly: m,
      shortsRatio: 0.4,
      formats: { short: 2, long: 0, short365d: 1, long365d: 0 },
      recentVideos: [
        { videoId: 'vidA0000001', title: expect.any(String) as string, watchedAt: NOW },
        {
          videoId: 'vidA0000001',
          title: expect.any(String) as string,
          watchedAt: NOW - 90 * DAY,
          short: true,
        },
        {
          videoId: 'vidA0000002',
          title: expect.any(String) as string,
          watchedAt: NOW - 90 * DAY - 1,
        },
        { videoId: null, title: expect.any(String) as string, watchedAt: NOW - 365 * DAY },
        {
          videoId: 'vidA0000003',
          title: expect.any(String) as string,
          watchedAt: NOW - 365 * DAY - 1,
          short: true,
        },
      ],
      watches30d: 1,
      // NOW-365d-1ms falls in the year before.
      watchesPrev365d: 1,
      // NOW, NOW-90d (and -1ms, same day), NOW-365d.
      activeDays365d: 3,
      history: { start: HIST_START, counts: hist({ 5: 2, 14: 2, 17: 1 }) },
    })
    // rank 2 <= cutoff 2 → frequent
    expect(a.suggestion).toBe('frequent')
  })

  it('marks recent videos of at most three minutes as short', () => {
    const at = Date.UTC(2026, 0, 1)
    const events = [0, 45, 180, 181, null].map((_, i) => ({
      videoId: `v${i}`,
      title: '',
      channelId: 'UCa',
      channelName: 'a',
      watchedAt: at - i,
      isShorts: false,
    }))
    const r = computeStats(events, [{ channelId: 'UCa', url: '', title: 'a' }], {
      enrichment: {
        videoDurations: { v0: 0, v1: 45, v2: 180, v3: 181, v4: null },
        channels: {},
        asOf: at,
      },
    })
    expect(r.channels[0].stats.recentVideos.map((v) => v.short ?? false)).toEqual([
      false,
      true,
      true,
      false,
      false,
    ])
  })

  it('recentVideos carries the event title', () => {
    const e = ev('q', NOW, 'vidQ0000001')
    const r = computeStats([e], [sub('q', 'Q')])
    expect(r.channels[0].stats.recentVideos).toEqual([
      { videoId: 'vidQ0000001', title: e.title, watchedAt: NOW },
    ])
  })

  it('channel B: keeps recentVideos newest first, unique ids, shorts', () => {
    const b = byId(res.channels, 'b')
    const m = zeros()
    m[23] = 6
    expect(b.stats.totalWatches).toBe(6)
    expect(b.stats.watches90d).toBe(6)
    expect(b.stats.watches365d).toBe(6)
    expect(b.stats.uniqueVideos).toBe(2)
    expect(b.stats.lastWatchedAt).toBe(NOW - DAY)
    expect(b.stats.firstWatchedAt).toBe(NOW - 6 * DAY)
    expect(b.stats.share365d).toBe(6 / 18)
    expect(b.stats.rank365d).toBe(1)
    expect(b.stats.monthly).toEqual(m)
    expect(b.stats.shortsRatio).toBe(0.5)
    expect(b.stats.recentVideos.map((v) => v.watchedAt)).toEqual(
      [1, 2, 3, 4, 5, 6].map((k) => NOW - k * DAY),
    )
    expect(b.stats.recentVideos.map((v) => v.videoId)).toEqual([
      'vidB0000001',
      'vidB0000000',
      'vidB0000001',
      'vidB0000000',
      'vidB0000001',
      'vidB0000000',
    ])
    expect(b.suggestion).toBe('frequent') // 90d 6 >= 5
  })

  it('channel C: never watched', () => {
    const c = byId(res.channels, 'c')
    expect(c.stats).toEqual<ChannelStats>({
      totalWatches: 0,
      watches90d: 0,
      watches365d: 0,
      uniqueVideos: 0,
      lastWatchedAt: null,
      firstWatchedAt: null,
      share365d: 0,
      rank365d: 5, // tied with D at 0
      monthly: zeros(),
      shortsRatio: 0,
      formats: { short: 0, long: 0, short365d: 0, long365d: 0 },
      recentVideos: [],
      watches30d: 0,
      watchesPrev365d: 0,
      activeDays365d: 0,
      history: { start: HIST_START, counts: hist({}) },
    })
    expect(c.suggestion).toBe('never')
  })

  it('channel D: stale, outside the 24-month span', () => {
    const d = byId(res.channels, 'd')
    // NOW-400d = 2025-05-11 → May 2025 = 13 months before Jun 2026 → [10]
    const m = zeros()
    m[10] = 1
    expect(d.stats.totalWatches).toBe(1)
    expect(d.stats.watches90d).toBe(0)
    expect(d.stats.watches365d).toBe(0)
    expect(d.stats.uniqueVideos).toBe(1)
    expect(d.stats.lastWatchedAt).toBe(NOW - 400 * DAY)
    expect(d.stats.firstWatchedAt).toBe(NOW - 400 * DAY)
    expect(d.stats.share365d).toBe(0)
    expect(d.stats.rank365d).toBe(5)
    expect(d.stats.monthly).toEqual(m)
    expect(d.stats.shortsRatio).toBe(0)
    expect(d.suggestion).toBe('stale')
  })

  it('channel E: neutral (rank 3 > cutoff 2, 90d below 5)', () => {
    const e = byId(res.channels, 'e')
    const m = zeros()
    m[20] = 3
    expect(e.stats.totalWatches).toBe(3)
    expect(e.stats.watches90d).toBe(0)
    expect(e.stats.watches365d).toBe(3)
    expect(e.stats.uniqueVideos).toBe(3)
    expect(e.stats.lastWatchedAt).toBe(NOW - 100 * DAY)
    expect(e.stats.firstWatchedAt).toBe(NOW - 102 * DAY)
    expect(e.stats.share365d).toBe(3 / 18)
    expect(e.stats.rank365d).toBe(3)
    expect(e.stats.monthly).toEqual(m)
    expect(e.suggestion).toBe('neutral')
  })

  it('channel F: rare', () => {
    const f = byId(res.channels, 'f')
    const m = zeros()
    m[23] = 1 // Jun 5
    m[22] = 1 // May 26
    expect(f.stats.watches90d).toBe(2)
    expect(f.stats.watches365d).toBe(2)
    expect(f.stats.share365d).toBe(2 / 18)
    expect(f.stats.rank365d).toBe(4)
    expect(f.stats.monthly).toEqual(m)
    expect(f.suggestion).toBe('rare')
  })

  it('competition ranking with ties: 5,3,3,1 → 1,2,2,4', () => {
    const evs = [
      ...Array.from({ length: 5 }, (_, i) => ev('p', NOW - i * DAY)),
      ...Array.from({ length: 3 }, (_, i) => ev('q', NOW - i * DAY)),
      ...Array.from({ length: 3 }, (_, i) => ev('r', NOW - i * DAY)),
      ev('s', NOW),
    ]
    const r = computeStats(evs, [sub('s', 'S'), sub('r', 'R'), sub('q', 'Q'), sub('p', 'P')])
    expect(['p', 'q', 'r', 's'].map((c) => byId(r.channels, c).stats.rank365d)).toEqual([
      1, 2, 2, 4,
    ])
  })

  it('monthly buckets respect tzOffsetMinutes at a month boundary (KST)', () => {
    const evs = [
      ev('g', NOW), // Jun 15 (both)
      ev('g', Date.UTC(2026, 4, 31, 15)), // UTC May 31 15:00 = KST Jun 1 00:00
      ev('g', Date.UTC(2026, 4, 31, 14, 59, 59, 999)), // KST May 31 23:59:59.999
      ev('g', Date.UTC(2024, 5, 30, 15)), // UTC Jun 30 2024 = KST Jul 1 2024 (23 months back)
      ev('g', Date.UTC(2024, 5, 30, 14)), // KST Jun 30 2024: 24 months back → ignored
    ]
    const subs = [sub('g', 'G')]

    const kst = computeStats(evs, subs, { tzOffsetMinutes: 540 })
    const mk = zeros()
    mk[23] = 2
    mk[22] = 1
    mk[0] = 1
    expect(kst.channels[0].stats.monthly).toEqual(mk)

    const utc = computeStats(evs, subs)
    const mu = zeros()
    mu[23] = 1
    mu[22] = 2
    // both 2024 events are Jun 2024 in UTC → ignored
    expect(utc.channels[0].stats.monthly).toEqual(mu)
    expect(utc.channels[0].stats.totalWatches).toBe(5)
  })

  it('handles no events', () => {
    const before = Date.now()
    const r = computeStats([], [sub('a', 'Alpha')])
    expect(r.now).toBeGreaterThanOrEqual(before)
    expect(r.firstAt).toBeNull()
    expect(r.totalWatches365d).toBe(0)
    expect(r.channels[0].suggestion).toBe('never')
    expect(r.channels[0].stats.rank365d).toBe(1)
  })

  it('threshold override changes suggestions', () => {
    const t: Thresholds = { staleDays: 30, rareMax: 3, frequent90d: 7, frequentTopRatio: 0 }
    const r = computeStats(events, subs, { thresholds: t })
    const got = Object.fromEntries(r.channels.map((c) => [c.title, c.suggestion]))
    expect(got).toEqual({
      Alpha: 'neutral', // 365d 4 > 3, 90d 2 < 7, top cutoff ceil(0) = 0
      Bravo: 'neutral', // 90d 6 < 7
      Charlie: 'never',
      Delta: 'stale',
      Echo: 'stale', // last NOW-100d < NOW-30d
      Foxtrot: 'rare', // 365d 2 <= 3, last NOW-10d is fresh
    })
  })
})

describe('suggest', () => {
  const base: ChannelStats = {
    totalWatches: 10,
    watches90d: 0,
    watches365d: 3,
    uniqueVideos: 10,
    lastWatchedAt: NOW,
    firstWatchedAt: NOW - 500 * DAY,
    share365d: 0.1,
    rank365d: 50,
    monthly: zeros(),
    shortsRatio: 0,
    recentVideos: [],
  }
  const s = (o: Partial<ChannelStats>, subCount = 100, t?: Thresholds): Suggestion =>
    suggest({ ...base, ...o }, subCount, NOW, t)

  it('covers each branch', () => {
    expect(s({ totalWatches: 0, lastWatchedAt: null, watches365d: 0 })).toBe('never')
    expect(s({ lastWatchedAt: NOW - 365 * DAY - 1, watches365d: 0 })).toBe('stale')
    // exactly 365 days ago is not stale (and counts in the 365d window)
    expect(s({ lastWatchedAt: NOW - 365 * DAY, watches365d: 1 })).toBe('rare')
    expect(s({ watches365d: 2 })).toBe('rare')
    expect(s({ watches365d: 3, watches90d: 5 })).toBe('frequent')
    expect(s({ watches365d: 3, watches90d: 4 })).toBe('neutral')
    // top 20% of 100 = rank <= 20
    expect(s({ rank365d: 20 })).toBe('frequent')
    expect(s({ rank365d: 21 })).toBe('neutral')
    // rare wins over frequent (first match)
    expect(s({ watches365d: 2, watches90d: 2, rank365d: 1 })).toBe('rare')
    // rank only counts when watches365d > 0
    expect(s({ watches365d: 0, rank365d: 1, lastWatchedAt: NOW - 400 * DAY })).toBe('stale')
    expect(s({ watches365d: 0, rank365d: 1 })).toBe('neutral')
  })

  it('uses DEFAULT_THRESHOLDS by default and accepts overrides', () => {
    expect(DEFAULT_THRESHOLDS).toEqual({
      staleDays: 365,
      rareMax: 2,
      frequent90d: 5,
      frequentTopRatio: 0.2,
    })
    const t: Thresholds = { ...DEFAULT_THRESHOLDS, rareMax: 3 }
    expect(s({}, 100)).toBe('neutral')
    expect(s({}, 100, t)).toBe('rare')
  })
})

describe('sortChannels', () => {
  const rep = (
    title: string,
    suggestion: Suggestion,
    lastWatchedAt: number | null,
    totalWatches: number,
  ): ChannelReport => ({
    channelId: cid(title[0]),
    title,
    url: '',
    suggestion,
    stats: { ...emptyStats(), lastWatchedAt, totalWatches },
  })
  const emptyStats = (): ChannelStats => ({
    totalWatches: 0,
    watches90d: 0,
    watches365d: 0,
    uniqueVideos: 0,
    lastWatchedAt: null,
    firstWatchedAt: null,
    share365d: 0,
    rank365d: 1,
    monthly: zeros(),
    shortsRatio: 0,
    recentVideos: [],
  })

  const input = [
    rep('freq-new', 'frequent', 300, 50),
    rep('neutral', 'neutral', 100, 7),
    rep('freq-old', 'frequent', 200, 50),
    rep('rare-b', 'rare', 150, 2),
    rep('rare-a', 'rare', 150, 2),
    rep('stale', 'stale', 10, 3),
    rep('never-z', 'never', null, 0),
    rep('never-y', 'never', null, 0),
  ]

  it('suggestion (default): group order, then lastWatchedAt asc, then title', () => {
    const copy = [...input]
    const out = sortChannels(input)
    expect(out.map((c) => c.title)).toEqual([
      'never-y',
      'never-z',
      'stale',
      'rare-a',
      'rare-b',
      'neutral',
      'freq-old',
      'freq-new',
    ])
    expect(input).toEqual(copy) // not mutated
    expect(out).not.toBe(input)
    expect(sortChannels(input, 'suggestion').map((c) => c.title)).toEqual(out.map((c) => c.title))
  })

  it('null lastWatchedAt sorts first within a group', () => {
    const out = sortChannels([rep('b', 'neutral', 5, 1), rep('a', 'neutral', null, 0)])
    expect(out.map((c) => c.title)).toEqual(['a', 'b'])
  })

  it('name: Korean collation', () => {
    const out = sortChannels(
      [rep('다람쥐', 'rare', 1, 1), rep('가나다', 'never', null, 0), rep('나무', 'stale', 1, 1)],
      'name',
    )
    expect(out.map((c) => c.title)).toEqual(['가나다', '나무', '다람쥐'])
  })

  it('most: totalWatches desc, tie → title', () => {
    expect(sortChannels(input, 'most').map((c) => c.title)).toEqual([
      'freq-new',
      'freq-old',
      'neutral',
      'stale',
      'rare-a',
      'rare-b',
      'never-y',
      'never-z',
    ])
  })

  it('random: stable for a seed, a permutation, and a new seed reshuffles', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({
      ...rep(`ch${i}`, 'neutral', null, i),
      channelId: `UC${String(i).padStart(22, '0')}`,
    }))
    const ids = (seed: number) => sortChannels(many, 'random', seed).map((c) => c.channelId)
    expect(ids(7)).toEqual(ids(7))
    expect(ids(7)).toEqual(sortChannels([...many].reverse(), 'random', 7).map((c) => c.channelId))
    expect([...ids(7)].sort()).toEqual(many.map((c) => c.channelId).sort())
    expect(ids(7)).not.toEqual(many.map((c) => c.channelId))
    expect(ids(8)).not.toEqual(ids(7))
  })
})

describe('performance', () => {
  it('100k events × 1000 subs in < 2000ms', () => {
    const subs: Subscription[] = Array.from({ length: 1000 }, (_, i) => ({
      channelId: 'UC' + String(i).padStart(22, '0'),
      title: `Channel ${i}`,
      url: '',
    }))
    const events: WatchEvent[] = Array.from({ length: 100_000 }, (_, i) => ({
      // ~10% of events go to non-subscribed channels
      channelId: 'UC' + String((i * 7) % 1100).padStart(22, '0'),
      watchedAt: NOW - ((i * 104_729) % (800 * DAY)),
      videoId: 'v' + String(i % 30_000).padStart(10, '0'),
      isShorts: i % 3 === 0,
      title: `Video ${i}`,
    }))
    const t0 = performance.now()
    const r = computeStats(events, subs, { tzOffsetMinutes: 540 })
    sortChannels(r.channels)
    const ms = performance.now() - t0
    expect(r.channels).toHaveLength(1000)
    const counted = r.channels.reduce((n, c) => n + c.stats.totalWatches, 0)
    expect(counted).toBeLessThan(100_000)
    expect(ms).toBeLessThan(2000)
  })
})
