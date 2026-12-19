import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  assess,
  dormancyAlert,
  passionOf,
  passionStreak,
  peakOf,
  PASSION_MIN,
  yearlyOf,
} from '../src/lib/assess'
import { KO } from '../src/lib/i18n/core'
import { computeStats, DAY, DEFAULT_THRESHOLDS, HISTORY_MONTHS_MAX } from '../src/lib/stats'
import type {
  ChannelActivity,
  ChannelReport,
  ChannelStats,
  MonthlyHistory,
  WatchEvent,
} from '../src/lib/types'

const cid = (c: string): string => 'UC' + c.repeat(22)
const sub = (c: string) => ({ channelId: cid(c), title: c, url: '' })
const ev = (c: string, watchedAt: number, videoId: string | null = null): WatchEvent => ({
  channelId: cid(c),
  watchedAt,
  videoId,
  isShorts: false,
  title: 't',
})

/** 2026-06-15 12:00 UTC. */
const NOW = Date.UTC(2026, 5, 15, 12)
const JUN_2026 = 2026 * 12 + 5

const baseStats = (over: Partial<ChannelStats> = {}): ChannelStats => ({
  totalWatches: 0,
  watches90d: 0,
  watches365d: 0,
  uniqueVideos: 0,
  lastWatchedAt: null,
  firstWatchedAt: null,
  share365d: 0,
  rank365d: 10,
  monthly: new Array<number>(24).fill(0),
  shortsRatio: 0,
  recentVideos: [],
  ...over,
})
const report = (stats: ChannelStats, activity?: ChannelReport['activity']): ChannelReport => ({
  channelId: cid('a'),
  title: 'A',
  url: '',
  stats,
  suggestion: 'neutral',
  ...(activity ? { activity } : {}),
})
/** History ending in Jun 2026 with the given counts (oldest first). */
const histOf = (counts: number[]): MonthlyHistory => ({
  start: JUN_2026 - counts.length + 1,
  counts,
})

describe('computeStats: version 2 fields', () => {
  it('watch time per window, monthly seconds, prev year, active days', () => {
    const events = [
      ev('a', NOW, 'v1'),
      ev('a', NOW - 2 * 3600_000, 'v1'), // same day
      ev('a', NOW - 40 * DAY, 'v2'),
      ev('a', NOW - 200 * DAY, 'v3'),
      ev('a', NOW - 500 * DAY, 'v2'), // year before
      ev('a', NOW - 800 * DAY, 'v2'), // older than that
    ]
    const r = computeStats(events, [sub('a')], {
      now: NOW,
      enrichment: { videoDurations: { v1: 60, v2: 600, v3: 3000 }, channels: {}, asOf: NOW },
    })
    const s = r.channels[0].stats
    expect(s.watches30d).toBe(2)
    expect(s.watchTime30dSec).toBe(120)
    expect(s.watchTime90dSec).toBe(720)
    expect(s.watchTime365dSec).toBe(3720)
    expect(s.watchesPrev365d).toBe(1)
    expect(s.watchTimePrev365dSec).toBe(600)
    expect(s.activeDays365d).toBe(3)
    const h = s.history!
    expect(h.start).toBe(JUN_2026 - (h.counts.length - 1))
    expect(h.counts.reduce((x, y) => x + y, 0)).toBe(6)
    expect(h.sec!.reduce((x, y) => x + y, 0)).toBe(60 + 60 + 600 + 3000 + 600 + 600)
    expect(h.counts.at(-1)).toBe(2)
    // v1 (60 s) is the only Short; the current month holds both of its watches.
    expect(h.shortSec!.reduce((x, y) => x + y, 0)).toBe(120)
    expect(h.shortSec!.at(-1)).toBe(120)
    expect(h.sec!.at(-1)).toBe(120)
  })

  it('history spans the whole history but at most HISTORY_MONTHS_MAX months', () => {
    const r = computeStats([ev('a', NOW), ev('b', NOW - 15 * 365 * DAY)], [sub('a'), sub('b')], {
      now: NOW,
    })
    for (const c of r.channels) {
      expect(c.stats.history!.counts).toHaveLength(HISTORY_MONTHS_MAX)
      expect(c.stats.history!.sec).toBeUndefined()
      expect(c.stats.history!.shortSec).toBeUndefined()
    }
    // Too old for the series; still counted in the totals.
    const b = r.channels.find((c) => c.channelId === cid('b'))!
    expect(b.stats.history!.counts.every((v) => v === 0)).toBe(true)
    expect(b.stats.totalWatches).toBe(1)
  })

  it('recentWatched: newest uploads that appear in my history', () => {
    const up = (id: string) => ({ id, title: 'x', publishedAt: NOW })
    const r = computeStats([ev('a', NOW, 'u1'), ev('a', NOW, 'zz')], [sub('a')], {
      now: NOW,
      enrichment: {
        videoDurations: {},
        asOf: NOW,
        channels: {
          [cid('a')]: {
            found: true,
            fetchedAt: NOW,
            lastUploadAt: NOW,
            recentUploads: [up('u1'), up('u2'), up('u3')],
          },
        },
      },
    })
    expect(r.channels[0].activity).toMatchObject({ recentTotal: 3, recentWatched: 1 })
  })
})

describe('peak, passion, yearly', () => {
  const h = histOf([0, 5, 2, 9, 0, 4, 1, 0])
  it('peak is the busiest month (latest on ties)', () => {
    expect(peakOf(h)).toEqual({ month: h.start + 3, count: 9 })
    expect(peakOf(histOf([3, 3]))).toEqual({ month: JUN_2026, count: 3 })
    expect(peakOf(histOf([0, 0]))).toBeNull()
    expect(peakOf(undefined)).toBeNull()
  })
  it(`passion: first and last month with ${PASSION_MIN}+ watches`, () => {
    expect(passionOf(h)).toEqual({ from: h.start + 1, to: h.start + 5, months: 3 })
    expect(passionOf(histOf([1, 2, 3]))).toBeNull()
  })
  it('yearly sums calendar years', () => {
    const y = yearlyOf({ start: 2024 * 12 + 10, counts: [1, 2, 3, 4], sec: [10, 20, 30, 40] })
    expect(y).toEqual([
      { year: 2024, count: 3, sec: 30 },
      { year: 2025, count: 7, sec: 70 },
    ])
    expect(KO.month(2024 * 12 + 10)).toBe('2024년 11월')
  })
})

describe('assess', () => {
  it('never watched → unsubscribe', () => {
    const a = assess(report(baseStats()), NOW, DEFAULT_THRESHOLDS, 10)
    expect(a.verdict).toBe('unsub')
    expect(a.reasons[0].text).toContain('영상이 없어요')
  })

  it('a channel YouTube no longer has → unsubscribe, however much it was watched', () => {
    const a = assess(
      {
        ...report(
          baseStats({
            totalWatches: 40,
            watches365d: 30,
            watches90d: 12,
            lastWatchedAt: NOW - 2 * DAY,
            rank365d: 1,
          }),
        ),
        gone: true,
      },
      NOW,
      DEFAULT_THRESHOLDS,
      10,
    )
    expect(a.verdict).toBe('unsub')
    expect(a.reasons.find((r) => r.pinned)?.text).toContain('찾을 수 없어요')
  })

  it('stale + passion long gone + inactive channel → unsubscribe, numbers in the reasons', () => {
    const counts = new Array<number>(36).fill(0)
    counts[2] = 8 // Aug 2023: last passionate month, long ago
    const a = assess(
      report(
        baseStats({
          totalWatches: 8,
          lastWatchedAt: NOW - 700 * DAY,
          firstWatchedAt: NOW - 1000 * DAY,
          watchesPrev365d: 0,
          history: histOf(counts),
        }),
        { lastUploadAt: NOW - 800 * DAY, asOf: NOW },
      ),
      NOW,
      DEFAULT_THRESHOLDS,
      10,
    )
    expect(a.verdict).toBe('unsub')
    // The channel's last upload (YouTube API) is listed last, for reference, without points.
    expect(a.score).toBe(-3 - 1)
    expect(a.reasons.map((r) => [r.text, r.points, r.source])).toEqual([
      ['마지막 시청 1년 전', -3, 'takeout'],
      [
        expect.stringMatching(/^열심히 본 마지막 달 2023년 \d+월 \(\d+년 넘게 지남\)$/) as string,
        -1,
        'takeout',
      ],
      ['채널 마지막 업로드 2년 전', 0, 'api'],
    ])
  })

  it('frequent, top ranked, still passionate, growing → keep', () => {
    const counts = new Array<number>(24).fill(1)
    counts[23] = 6
    const a = assess(
      report(
        baseStats({
          totalWatches: 40,
          watches90d: 9,
          watches365d: 20,
          watchesPrev365d: 8,
          activeDays365d: 15,
          rank365d: 1,
          lastWatchedAt: NOW - DAY,
          firstWatchedAt: NOW - 700 * DAY,
          watchTime365dSec: 5 * 3600,
          history: histOf(counts),
        }),
        {
          lastUploadAt: NOW - DAY,
          asOf: NOW,
          recentTotal: 6,
          recentWatched: 3,
        },
      ),
      NOW,
      DEFAULT_THRESHOLDS,
      10,
    )
    expect(a.verdict).toBe('keep')
    expect(a.trend).toBe(2.5)
    const texts = a.reasons.map((r) => r.text)
    expect(texts).toContain('지난 90일 9회 시청')
    expect(texts).toContain('구독 10개 중 시청 1위 (상위 10%)')
    expect(texts).toContain('1년 전보다 늘었어요 (8회 → 20회)')
    expect(texts).toContain('이번 달에도 월 4회 이상 시청')
    expect(texts).toContain('지난 1년 중 15일 시청')
    expect(texts).toContain('지난 1년 약 5시간 시청 (Subsift 추정)')
    expect(texts).toContain('채널 최근 영상 6개 중 3개 시청')
    // Strongest first; the API reference lines after the scored ones.
    const scored = a.reasons.filter((r) => r.source === 'takeout')
    const pts = scored.map((r) => Math.abs(r.points))
    expect([...pts].sort((x, y) => y - x)).toEqual(pts)
    expect(a.reasons.slice(scored.length).every((r) => r.source === 'api')).toBe(true)
  })

  it('a sharp drop counts against the channel; ignored new uploads are only a reference', () => {
    const a = assess(
      report(
        baseStats({
          totalWatches: 30,
          watches90d: 1,
          watches365d: 3,
          watchesPrev365d: 25,
          rank365d: 8,
          lastWatchedAt: NOW - 60 * DAY,
        }),
        {
          lastUploadAt: NOW - DAY,
          asOf: NOW,
          recentTotal: 6,
          recentWatched: 0,
        },
      ),
      NOW,
      DEFAULT_THRESHOLDS,
      10,
    )
    expect(a.reasons.map((r) => [r.text, r.points])).toEqual([
      ['1년 전보다 88% 줄었어요 (25회 → 3회)', -1],
      ['채널 최근 영상 6개 중 본 영상이 없어요', 0],
    ])
    expect(a.score).toBe(-1)
    expect(a.verdict).toBe('hold')
  })

  it('thin evidence → hold; data from older imports (no v2 fields) still works', () => {
    const a = assess(
      report(baseStats({ totalWatches: 3, watches90d: 1, watches365d: 3, lastWatchedAt: NOW })),
      NOW,
    )
    expect(a).toMatchObject({ verdict: 'hold', peak: null, passion: null, trend: null })
  })
})

describe('highlights', () => {
  const keys = (a: ReturnType<typeof assess>) => a.highlights.map((h) => h.key)
  const act = (over: Partial<NonNullable<ChannelReport['activity']>> = {}) => ({
    lastUploadAt: NOW - DAY,
    asOf: NOW,
    ...over,
  })

  it('never watched: 0회 first, still at least two', () => {
    const a = assess(report(baseStats()), NOW, DEFAULT_THRESHOLDS, 10)
    expect(a.highlights[0]).toMatchObject({ key: 'never', value: '0회', tone: 'bad' })
    expect(a.highlights.length).toBeGreaterThanOrEqual(2)
  })

  it('sharp drop shows ↓% with the counts; no duplicate 1-year fallback', () => {
    const a = assess(
      report(
        baseStats({ totalWatches: 30, watches365d: 3, watchesPrev365d: 25, lastWatchedAt: NOW }),
      ),
      NOW,
      DEFAULT_THRESHOLDS,
      10,
    )
    expect(a.highlights[0]).toMatchObject({
      key: 'drop',
      value: '↓88%',
      sub: '25회 → 3회',
      tone: 'bad',
    })
    expect(keys(a)).not.toContain('year')
    expect(keys(a)).toContain('total')
  })

  it('big rise is good', () => {
    const a = assess(
      report(baseStats({ totalWatches: 30, watches365d: 20, watchesPrev365d: 8 })),
      NOW,
      DEFAULT_THRESHOLDS,
      10,
    )
    expect(a.highlights.find((h) => h.key === 'rise')).toMatchObject({
      value: '↑150%',
      tone: 'good',
    })
  })

  it('top rank outranks the fallbacks', () => {
    const a = assess(
      report(baseStats({ totalWatches: 30, watches365d: 20, rank365d: 2 })),
      NOW,
      DEFAULT_THRESHOLDS,
      500,
    )
    expect(a.highlights[0]).toMatchObject({ key: 'rank', value: '2위', sub: '상위 0.4%' })
  })

  it('inactive channel', () => {
    const a = assess(
      report(
        baseStats({ totalWatches: 3, watches365d: 1 }),
        act({ lastUploadAt: NOW - 800 * DAY }),
      ),
      NOW,
      DEFAULT_THRESHOLDS,
      10,
    )
    // A plain fact from the YouTube API: shown, but not toned for a side.
    expect(a.highlights[0]).toMatchObject({ key: 'inactive', value: '2년째 없음', tone: 'neutral' })
    const none = assess(report(baseStats({ totalWatches: 3 }), act({ lastUploadAt: null })), NOW)
    expect(none.highlights.find((h) => h.key === 'inactive')?.value).toBe('영상 없음')
    // Said outright, as a fact, and shown on the card's tiles without a side.
    expect(none.reasons.find((r) => r.pinned)).toMatchObject({
      text: '채널에 공개 영상이 없어요',
      points: 0,
      source: 'api',
    })
    expect(none.tiles.find((x) => x.key === 'inactive')?.tone).toBe('neutral')
  })

  it('recent uploads ignored / watched', () => {
    const ignored = assess(
      report(baseStats({ totalWatches: 3 }), act({ recentTotal: 6, recentWatched: 0 })),
      NOW,
    )
    expect(ignored.highlights.find((h) => h.key === 'recent-uploads')).toMatchObject({
      value: '0/6 시청',
      tone: 'neutral',
    })
    const seen = assess(
      report(baseStats({ totalWatches: 3 }), act({ recentTotal: 6, recentWatched: 4 })),
      NOW,
    )
    expect(seen.highlights.find((h) => h.key === 'recent-uploads')?.tone).toBe('neutral')
  })

  it('passion streak counts months up to now (running month may be short)', () => {
    expect(passionStreak(histOf([0, 5, 6, 7, 1]), JUN_2026)).toBe(3)
    expect(passionStreak(histOf([0, 5, 6, 7, 4]), JUN_2026)).toBe(4)
    expect(passionStreak(histOf([5, 5, 0, 1]), JUN_2026)).toBe(0)
    const a = assess(report(baseStats({ totalWatches: 30, history: histOf([0, 5, 6, 7, 1]) })), NOW)
    expect(a.highlights.find((h) => h.key === 'passion')).toMatchObject({
      value: '3개월째',
      tone: 'good',
    })
  })

  it('passion ended long ago', () => {
    const counts = new Array<number>(36).fill(0)
    counts[2] = 8
    const a = assess(report(baseStats({ totalWatches: 8, history: histOf(counts) })), NOW)
    const h = a.highlights.find((x) => x.key === 'passion-ended')!
    expect(h.value).toBe('2년 전')
    expect(h.sub).toMatch(/^2023년/)
  })

  it('always ≥ 2, sorted by weight, short values', () => {
    const cases = [
      baseStats(),
      baseStats({ totalWatches: 5, watches365d: 2 }),
      baseStats({
        totalWatches: 40,
        watches90d: 9,
        watches365d: 20,
        watchesPrev365d: 2,
        rank365d: 1,
        share365d: 0.1,
        shortsRatio: 0.9,
        watchTimeSec: 30 * 3600,
        firstWatchedAt: NOW - 6 * 365 * DAY,
        history: histOf([0, 9, 6, 7, 4]),
      }),
    ]
    for (const st of cases) {
      const r = report(st, act({ recentTotal: 5, recentWatched: 3 }))
      const a = assess(r, NOW, DEFAULT_THRESHOLDS, 50)
      expect(a.highlights.length).toBeGreaterThanOrEqual(2)
      const w = a.highlights.map((h) => h.weight)
      expect([...w].sort((x, y) => y - x)).toEqual(w)
      for (const h of a.highlights) expect([...h.value].length).toBeLessThanOrEqual(8)
      expect(new Set(keys(a)).size).toBe(a.highlights.length)
    }
  })
})

describe('tiles', () => {
  const tone = (a: ReturnType<typeof assess>, key: string) =>
    a.tiles.find((x) => x.key === key)?.tone

  it('the same sides as the reasons: busy and recent speak for keeping', () => {
    const a = assess(
      report(
        baseStats({
          totalWatches: 40,
          watches90d: 12,
          watches365d: 30,
          lastWatchedAt: NOW - DAY,
          activeDays365d: 20,
        }),
      ),
      NOW,
    )
    expect(tone(a, '90d')).toBe('good')
    expect(tone(a, '365d')).toBe('good')
    expect(tone(a, 'last')).toBe('good')
  })

  it('stale and rare speak for unsubscribing', () => {
    const a = assess(
      report(
        baseStats({
          totalWatches: 3,
          watches365d: 0,
          lastWatchedAt: NOW - 800 * DAY,
          firstWatchedAt: NOW - 900 * DAY,
        }),
      ),
      NOW,
    )
    expect(tone(a, 'last')).toBe('bad')
    expect(tone(a, '365d')).toBe('bad')
  })

  it('never watched: the totals are marked as well', () => {
    const a = assess(report(baseStats()), NOW)
    expect(tone(a, 'last')).toBe('bad')
    expect(tone(a, 'all')).toBe('bad')
  })

  it('always 4 or 6 tiles with unique keys', () => {
    for (const st of [
      baseStats(),
      baseStats({ totalWatches: 3, watches90d: 1, watches365d: 3, lastWatchedAt: NOW }),
      baseStats({
        totalWatches: 90,
        watches90d: 30,
        watches365d: 80,
        lastWatchedAt: NOW,
        rank365d: 1,
      }),
    ]) {
      const a = assess(report(st), NOW, DEFAULT_THRESHOLDS, 100)
      expect([4, 6]).toContain(a.tiles.length)
      expect(new Set(a.tiles.map((x) => x.key)).size).toBe(a.tiles.length)
    }
  })
})

describe('dormancyAlert', () => {
  const asOf = Date.UTC(2026, 11, 1)
  const act = (lastUploadAt: number | null, videoCount?: number) => ({
    lastUploadAt,
    asOf,
    ...(videoCount !== undefined ? { videoCount } : {}),
  })

  it('says nothing without activity or with a recent upload', () => {
    expect(dormancyAlert(undefined)).toBeNull()
    expect(dormancyAlert(act(asOf - 10 * DAY))).toBeNull()
    expect(dormancyAlert(act(asOf - 91 * DAY))).toBeNull()
  })

  it('flags a channel YouTube no longer has, before anything else', () => {
    expect(dormancyAlert(undefined, undefined, true)).toBe('삭제됐거나 정지된 채널')
    expect(dormancyAlert(act(asOf - 10 * DAY), undefined, true)).toBe('삭제됐거나 정지된 채널')
  })

  it('flags a channel with no videos left', () => {
    expect(dormancyAlert(act(null))).toBe('영상이 없거나 모두 삭제된 채널')
    expect(dormancyAlert(act(asOf - 400 * DAY, 0))).toBe('영상이 없거나 모두 삭제된 채널')
  })

  it('flags three months or more without an upload, in months then years', () => {
    expect(dormancyAlert(act(asOf - 92 * DAY))).toBe('마지막 업로드가 3개월 전인 채널')
    expect(dormancyAlert(act(asOf - 200 * DAY))).toBe('마지막 업로드가 6개월 전인 채널')
    expect(dormancyAlert(act(asOf - 800 * DAY))).toBe('마지막 업로드가 2년 전인 채널')
  })
})

const SEQUENCES = [
  '90d,365d,last,all',
  '90d,365d,last,drop',
  '90d,365d,last,drop,inactive,peak',
  '90d,365d,last,drop,inactive,watch-time',
  '90d,365d,last,drop,watch-time,peak',
  '90d,365d,last,inactive',
  '90d,365d,last,inactive,drop,peak',
  '90d,365d,last,inactive,drop,watch-time',
  '90d,365d,last,inactive,rise,peak',
  '90d,365d,last,inactive,rise,watch-time',
  '90d,365d,last,inactive,watch-time,peak',
  '90d,365d,last,peak',
  '90d,365d,last,rank',
  '90d,365d,last,rank,drop,peak',
  '90d,365d,last,rank,drop,watch-time',
  '90d,365d,last,rank,inactive,drop',
  '90d,365d,last,rank,inactive,peak',
  '90d,365d,last,rank,inactive,rise',
  '90d,365d,last,rank,inactive,watch-time',
  '90d,365d,last,rank,rise,peak',
  '90d,365d,last,rank,rise,watch-time',
  '90d,365d,last,rank,watch-time,peak',
  '90d,365d,last,rise',
  '90d,365d,last,rise,watch-time,peak',
  '90d,365d,last,watch-time',
]
const DIGEST = '0d0dd0f9cfd5dc60fa2651ee6eb8ed1ef49e407ff85519d9c26deb84af5f2f2c'

describe('assess tiles: which tiles a channel gets', () => {
  const activities: (ChannelReport['activity'] | undefined)[] = [
    undefined,
    { lastUploadAt: NOW - 3 * DAY, asOf: NOW },
    { lastUploadAt: null, asOf: NOW },
  ]
  const histories = [
    undefined,
    histOf([0, 0, 0, 0, 0, 0]),
    histOf([1, 2, 6, 7, 1, 0, 0, 5, 2, 3, 1, 1]),
  ]

  /** Every coherent combination of the numbers the tiles and highlights are made from. */
  const grid = (): {
    name: string
    stats: ChannelStats
    activity: ChannelActivity | undefined
  }[] => {
    const rows = []
    for (const totalWatches of [0, 1, 3, 12, 60, 400]) {
      for (const watches365d of [0, 1, 3, 10, 30, 100]) {
        for (const watches90d of [0, 1, 6, 20]) {
          if (watches365d > totalWatches || watches90d > watches365d) continue
          for (const prev of [undefined, 0, 2, 10, 40]) {
            for (const last of [null, NOW - DAY, NOW - 60 * DAY, NOW - 400 * DAY]) {
              if ((last === null) !== (totalWatches === 0)) continue
              for (const rank365d of [1, 10, 100]) {
                for (const history of histories) {
                  for (const activity of activities) {
                    rows.push({
                      name: [
                        totalWatches,
                        watches365d,
                        watches90d,
                        prev,
                        last,
                        rank365d,
                        history?.counts.length,
                        activity?.lastUploadAt,
                      ].join('/'),
                      activity,
                      stats: baseStats({
                        totalWatches,
                        watches365d,
                        watches90d,
                        rank365d,
                        lastWatchedAt: last,
                        firstWatchedAt: totalWatches > 0 ? NOW - 500 * DAY : null,
                        watchesPrev365d: prev,
                        watchTimeSec: totalWatches * 600,
                        watchTime90dSec: watches90d * 600,
                        watchTime365dSec: watches365d * 600,
                        activeDays365d: Math.min(watches365d, 20),
                        ...(history ? { history } : {}),
                      }),
                    })
                  }
                }
              }
            }
          }
        }
      }
    }
    return rows
  }

  it('gives 4 or 6 tiles, the three basic ones first, with unique keys', () => {
    const rows = grid()
    expect(rows.length).toBeGreaterThan(1000)
    for (const row of rows) {
      const keys = assess(report(row.stats, row.activity), NOW, DEFAULT_THRESHOLDS, 10).tiles.map(
        (h) => h.key,
      )
      expect([4, 6], row.name).toContain(keys.length)
      expect(keys.slice(0, 3), row.name).toEqual(['90d', '365d', 'last'])
      expect(new Set(keys).size, row.name).toBe(keys.length)
    }
  })

  it('pins the set of tile key sequences', () => {
    const seen = new Map<string, number>()
    for (const row of grid()) {
      const keys = assess(report(row.stats, row.activity), NOW, DEFAULT_THRESHOLDS, 10).tiles.map(
        (h) => h.key,
      )
      seen.set(keys.join(','), (seen.get(keys.join(',')) ?? 0) + 1)
    }
    expect([...seen.keys()].sort()).toEqual(SEQUENCES)
    expect(seen.size).toBe(SEQUENCES.length)
  })

  // docs/POLICY.md: channel data from the YouTube API never changes the recommendation score.
  it('api reasons do not change the score: only lastUploadAt differs → same score', () => {
    const st = baseStats({ totalWatches: 3, watches90d: 1, watches365d: 3, lastWatchedAt: NOW })
    const OLD = NOW - 800 * DAY
    const RECENT = NOW - DAY
    const a = assess(report(st, { lastUploadAt: OLD, asOf: NOW }), NOW, DEFAULT_THRESHOLDS, 10)
    const b = assess(report(st, { lastUploadAt: RECENT, asOf: NOW }), NOW, DEFAULT_THRESHOLDS, 10)
    expect(a.score).toBe(b.score)
    expect(a.verdict).toBe(b.verdict)
  })

  it('api reasons carry no points and leave score and verdict as without channel data', () => {
    const variants: ChannelActivity[] = [
      { lastUploadAt: NOW - 3 * DAY, asOf: NOW, recentTotal: 6, recentWatched: 0 },
      { lastUploadAt: NOW - 3 * DAY, asOf: NOW, recentTotal: 6, recentWatched: 5 },
      { lastUploadAt: NOW - 800 * DAY, asOf: NOW },
      { lastUploadAt: null, asOf: NOW, videoCount: 0 },
    ]
    for (const row of grid()) {
      if (row.activity) continue
      const base = assess(report(row.stats), NOW, DEFAULT_THRESHOLDS, 10)
      for (const activity of variants) {
        const a = assess(report(row.stats, activity), NOW, DEFAULT_THRESHOLDS, 10)
        expect(a.score, row.name).toBe(base.score)
        expect(a.verdict, row.name).toBe(base.verdict)
        for (const r of a.reasons) if (r.source === 'api') expect(r.points, row.name).toBe(0)
        expect(
          a.reasons.filter((r) => r.source === 'takeout'),
          row.name,
        ).toEqual(base.reasons)
      }
    }
  })

  it('pins every verdict, score, reason and tile of the grid', () => {
    const hash = createHash('sha256')
    for (const row of grid()) {
      hash.update(
        JSON.stringify(assess(report(row.stats, row.activity), NOW, DEFAULT_THRESHOLDS, 10)),
      )
    }
    expect(hash.digest('hex')).toBe(DIGEST)
  })
})
