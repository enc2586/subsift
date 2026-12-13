import { describe, expect, it } from 'vitest'
import { SHORTS_MAX_SECONDS } from '../src/lib/analysis'
import type { ChannelEnrichment } from '../src/lib/analysis'
import { computeStats, DAY, DEFAULT_THRESHOLDS, sortChannels, suggest } from '../src/lib/stats'
import type { Subscription, WatchEvent } from '../src/lib/types'

const cid = (c: string): string => 'UC' + c.repeat(22)
const sub = (c: string): Subscription => ({
  channelId: cid(c),
  title: `Channel ${c}`,
  url: `https://www.youtube.com/channel/${cid(c)}`,
})
const ev = (
  c: string,
  watchedAt: number,
  videoId: string | null,
  isShorts = false,
): WatchEvent => ({
  channelId: cid(c),
  watchedAt,
  videoId,
  isShorts,
  title: 't',
})

const NOW = Date.UTC(2026, 5, 15, 12)
const ASOF = NOW + DAY

const enr = (over: Partial<ChannelEnrichment> = {}): ChannelEnrichment => ({
  found: true,
  fetchedAt: ASOF,
  ...over,
})

describe('computeStats with enrichment', () => {
  const subs = [sub('A'), sub('B'), sub('C')]
  const events = [
    ev('A', NOW, 'a1aaaaaaaaa'), // 600 s
    ev('A', NOW - 10 * DAY, 'a1aaaaaaaaa'), // repeat counts again
    ev('A', NOW - 400 * DAY, 'a2aaaaaaaaa'), // 100 s, outside 365d
    ev('A', NOW - 20 * DAY, 'a3aaaaaaaaa'), // unknown (absent)
    ev('A', NOW - 30 * DAY, 'a4aaaaaaaaa'), // null (deleted)
    ev('B', NOW - 5 * DAY, 'b1bbbbbbbbb', true), // 59 s
    ev('B', NOW - 6 * DAY, 'b2bbbbbbbbb', false), // 10 s -> Shorts by duration though !isShorts
  ]
  const durations = {
    a1aaaaaaaaa: 600,
    a2aaaaaaaaa: 100,
    a4aaaaaaaaa: null,
    b1bbbbbbbbb: SHORTS_MAX_SECONDS + 1,
    b2bbbbbbbbb: 10,
  }

  const stats = (extra: Partial<Parameters<typeof computeStats>[2]> = {}) =>
    computeStats(events, subs, {
      now: NOW,
      enrichment: { videoDurations: durations, channels: {}, asOf: ASOF },
      ...extra,
    })
  const by = (r: ReturnType<typeof stats>, c: string) =>
    r.channels.find((x) => x.channelId === cid(c))!

  it('sums durations with repeats, 365d window and coverage', () => {
    const a = by(stats(), 'A').stats
    expect(a.watchTimeSec).toBe(600 + 600 + 100)
    expect(a.watchTime365dSec).toBe(1200)
    expect(a.durationCoverage).toBeCloseTo(3 / 5)
  })

  it('uses duration for shortsRatio, /shorts/ rule as fallback, 0 coverage without watches', () => {
    const r = stats()
    // A: known durations 600, 600, 100 -> 1 of 3 <= 180
    expect(by(r, 'A').stats.shortsRatio).toBeCloseTo(1 / 3)
    // B: a /shorts/ URL counts whatever its length, and 10 s is short -> 2 of 2
    expect(by(r, 'B').stats.shortsRatio).toBe(1)
    expect(by(r, 'C').stats.durationCoverage).toBe(0)
    expect(by(r, 'C').stats.watchTimeSec).toBe(0)

    const none = computeStats(events, subs, {
      now: NOW,
      enrichment: { videoDurations: {}, channels: {}, asOf: ASOF },
    })
    expect(by(none, 'B').stats.shortsRatio).toBe(0.5) // 1 of 2 isShorts
    expect(by(none, 'B').stats.durationCoverage).toBe(0)
  })

  it('counts Shorts and long-form watches separately', () => {
    // A: 600 s twice in the year, 100 s before it; unknown and deleted videos are in neither.
    expect(by(stats(), 'A').stats.formats).toEqual({
      short: 1,
      long: 2,
      short365d: 0,
      long365d: 2,
    })
    // Without lengths only a /shorts/ URL counts, and nothing is assumed to be long-form.
    expect(by(computeStats(events, subs, { now: NOW }), 'B').stats.formats).toEqual({
      short: 1,
      long: 0,
      short365d: 1,
      long365d: 0,
    })
  })

  it('leaves the optional fields absent without enrichment', () => {
    const r = computeStats(events, subs, { now: NOW })
    const a = by(r, 'A')
    expect(a.stats).not.toHaveProperty('watchTimeSec')
    expect(a.stats).not.toHaveProperty('durationCoverage')
    expect(a).not.toHaveProperty('activity')
  })

  it('builds activity only for found channels with lastUploadAt', () => {
    const r = stats({
      enrichment: {
        videoDurations: durations,
        asOf: ASOF,
        channels: {
          [cid('A')]: enr({
            lastUploadAt: NOW - 3 * DAY,
            uploads90d: 4,
            uploads365d: 9,
            videoCount: 120,
            subscriberCount: 5000,
          }),
          [cid('B')]: enr(), // not fetched yet
          [cid('C')]: enr({ found: false, lastUploadAt: null }),
        },
      },
    })
    expect(by(r, 'A').activity).toEqual({
      lastUploadAt: NOW - 3 * DAY,
      uploads90d: 4,
      uploads365d: 9,
      videoCount: 120,
      subscriberCount: 5000,
      asOf: ASOF,
    })
    expect(by(r, 'B').activity).toBeUndefined()
    expect(by(r, 'C').activity).toBeUndefined()
    expect(by(r, 'C').gone).toBe(true)
    expect(by(r, 'A')).not.toHaveProperty('gone')
    expect(by(r, 'B')).not.toHaveProperty('gone')
  })
})

describe("'inactive' suggestion", () => {
  // A: neutral base (3 watches in 100d, rank low) ; B: rare ; C: stale ; D: never ; E: frequent
  const subs = [
    sub('A'),
    sub('B'),
    sub('C'),
    sub('D'),
    sub('E'),
    sub('F'),
    sub('G'),
    sub('H'),
    sub('I'),
  ]
  const events: WatchEvent[] = [
    ev('A', NOW - 100 * DAY, null),
    ev('A', NOW - 101 * DAY, null),
    ev('A', NOW - 102 * DAY, null),
    ev('B', NOW - 10 * DAY, null),
    ev('C', NOW - 400 * DAY, null),
    ...Array.from({ length: 6 }, (_, i) => ev('E', NOW - i * DAY, null)),
    ev('F', NOW - 50 * DAY, null),
    ...['H', 'I'].flatMap((c) => [60, 61, 62, 63].map((d) => ev(c, NOW - d * DAY, null))),
  ]
  const old = enr({ lastUploadAt: ASOF - 400 * DAY, uploads90d: 0, uploads365d: 0 })
  const channels: Record<string, ChannelEnrichment> = {
    [cid('A')]: old,
    [cid('B')]: enr({ lastUploadAt: null }),
    [cid('C')]: old,
    [cid('D')]: old,
    [cid('E')]: old,
    [cid('F')]: enr({ lastUploadAt: ASOF - 10 * DAY, uploads90d: 3, uploads365d: 9 }),
    [cid('G')]: old,
    [cid('H')]: enr({ lastUploadAt: ASOF - DAY, uploads90d: 1, uploads365d: 1 }),
    [cid('I')]: enr({ lastUploadAt: ASOF - DAY, uploads90d: 1, uploads365d: 1 }),
  }
  const run = () =>
    computeStats(events, subs, {
      now: NOW,
      enrichment: { videoDurations: {}, channels, asOf: ASOF },
    })
  const sug = (r: ReturnType<typeof run>, c: string) =>
    r.channels.find((x) => x.channelId === cid(c))!.suggestion

  it('replaces rare/neutral only', () => {
    const r = run()
    expect(sug(r, 'A')).toBe('inactive')
    expect(sug(r, 'B')).toBe('inactive') // rare + no uploads at all
    expect(sug(r, 'C')).toBe('stale')
    expect(sug(r, 'D')).toBe('never')
    expect(sug(r, 'E')).toBe('frequent')
    expect(sug(r, 'F')).toBe('rare') // channel still uploads
    expect(sug(r, 'G')).toBe('never')
  })

  it('sorts never, stale, inactive, rare, neutral, frequent', () => {
    const order = sortChannels(run().channels).map((c) => c.suggestion)
    const rank = ['never', 'stale', 'inactive', 'rare', 'neutral', 'frequent']
    expect(order.map((s) => rank.indexOf(s))).toEqual(
      [...order.map((s) => rank.indexOf(s))].sort((x, y) => x - y),
    )
    expect(order).toContain('inactive')
  })

  it('survives threshold re-application via stored activity', () => {
    const a = run().channels.find((c) => c.channelId === cid('A'))!
    expect(suggest(a.stats, 9, NOW, DEFAULT_THRESHOLDS, a.activity)).toBe('inactive')
    // The upload period is fixed at 365 days: the staleDays setting does not move it.
    expect(suggest(a.stats, 9, NOW, { ...DEFAULT_THRESHOLDS, staleDays: 500 }, a.activity)).toBe(
      'inactive',
    )
    // without activity the old signature is unchanged
    expect(suggest(a.stats, 9, NOW)).toBe('neutral')
  })
})
