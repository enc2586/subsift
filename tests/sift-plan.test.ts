import { describe, expect, it } from 'vitest'
import type { DecisionRecord } from '../src/lib/db'
import {
  RECOMMENDED_PLAN,
  SHORT_HISTORY_PLAN,
  SIFT_ALL_PLAN,
  countAuto,
  groupChannels,
  historyDays,
  planDecisions,
  planFor,
  planTotals,
  presetOf,
  sanitizePlan,
} from '../src/lib/sift-plan'
import { DEFAULT_THRESHOLDS, computeStats } from '../src/lib/stats'
import type { Subscription, Suggestion, WatchEvent } from '../src/lib/types'
import { ch } from './channel-fixture'

const of = (id: string, suggestion: Suggestion) => ({ ...ch(id), suggestion })
const channels = [
  of('n1', 'never'),
  of('s1', 'stale'),
  of('i1', 'inactive'),
  of('r1', 'rare'),
  of('m1', 'neutral'),
  of('m2', 'neutral'),
  of('f1', 'frequent'),
]
const rec = (channelId: string, decision: DecisionRecord['decision']): DecisionRecord => ({
  channelId,
  decision,
  at: 1,
})

describe('presetOf', () => {
  it('names the presets and calls anything else custom', () => {
    expect(presetOf({ ...RECOMMENDED_PLAN })).toBe('recommended')
    expect(presetOf({ ...SIFT_ALL_PLAN })).toBe('all')
    expect(presetOf({ ...RECOMMENDED_PLAN, frequent: 'sift' })).toBe('custom')
    expect(presetOf({ ...SHORT_HISTORY_PLAN })).toBe('recommended')
  })
})

describe('sanitizePlan', () => {
  it('fills missing and unknown values from the recommendation', () => {
    expect(sanitizePlan(undefined)).toEqual(RECOMMENDED_PLAN)
    expect(sanitizePlan({ never: 'keep', rare: 'bogus', frequent: 3 })).toEqual({
      ...RECOMMENDED_PLAN,
      never: 'keep',
    })
  })
})

describe('groupChannels', () => {
  it('buckets by suggestion', () => {
    const g = groupChannels(channels)
    expect(g.neutral.map((c) => c.channelId)).toEqual(['m1', 'm2'])
    expect(g.inactive).toHaveLength(1)
  })
})

describe('planTotals', () => {
  it('splits by the plan', () => {
    expect(planTotals(channels, RECOMMENDED_PLAN)).toEqual({ unsub: 3, sift: 3, keep: 1 })
    expect(planTotals(channels, SIFT_ALL_PLAN)).toEqual({ unsub: 0, sift: 7, keep: 0 })
  })

  it('counts existing keep/unsub decisions where they are; skips follow the plan', () => {
    const d = new Map([
      ['m1', rec('m1', 'unsub')],
      ['n1', rec('n1', 'keep')],
      ['r1', rec('r1', 'skip')],
    ])
    expect(planTotals(channels, RECOMMENDED_PLAN, d)).toEqual({ unsub: 3, sift: 2, keep: 2 })
  })
})

describe('planDecisions', () => {
  it('decides the non-sift groups, marked auto', () => {
    const out = planDecisions(channels, new Map(), RECOMMENDED_PLAN, 42)
    expect(out).toEqual([
      { channelId: 'n1', decision: 'unsub', at: 42, auto: true },
      { channelId: 's1', decision: 'unsub', at: 42, auto: true },
      { channelId: 'i1', decision: 'unsub', at: 42, auto: true },
      { channelId: 'f1', decision: 'keep', at: 42, auto: true },
    ])
  })

  it('decides nothing when everything is swiped', () => {
    expect(planDecisions(channels, new Map(), SIFT_ALL_PLAN, 1)).toEqual([])
  })

  it('leaves existing decisions and locked channels alone, but decides skipped ones', () => {
    const d = new Map([
      ['n1', rec('n1', 'keep')],
      ['s1', rec('s1', 'skip')],
    ])
    const out = planDecisions(channels, d, RECOMMENDED_PLAN, 1, new Set(['f1']))
    expect(out.map((r) => r.channelId)).toEqual(['s1', 'i1'])
  })
})

describe('short histories', () => {
  const DAY = 86_400_000
  const NOW = Date.UTC(2026, 11, 1)
  const id = (i: number) => `UC${String(i).padStart(22, '0')}`
  const subs = (n: number): Subscription[] =>
    Array.from({ length: n }, (_, i) => ({ channelId: id(i), url: '', title: `c${i}` }))
  const countBy = (records: DecisionRecord[]) => {
    const out: Partial<Record<DecisionRecord['decision'], number>> = {}
    for (const r of records) out[r.decision] = (out[r.decision] ?? 0) + 1
    return out
  }

  it.each([
    [null, 0],
    [NOW, 1],
    [NOW - 60 * DAY, 60],
    [NOW - 60 * DAY - 1, 61],
    [NOW - 364 * DAY, 364],
    [NOW - 365 * DAY, 365],
  ])('historyDays(%s) is %i', (firstAt, days) => {
    expect(historyDays(firstAt, NOW)).toBe(days)
  })

  it.each([
    [0, SHORT_HISTORY_PLAN],
    [60, SHORT_HISTORY_PLAN],
    [364, SHORT_HISTORY_PLAN],
    [365, RECOMMENDED_PLAN],
    [3000, RECOMMENDED_PLAN],
  ])('planFor(%i days)', (days, plan) => {
    expect(planFor(days)).toEqual(plan)
  })

  it('swipes never and stale instead of unsubscribing them, and keeps the rest', () => {
    expect(SHORT_HISTORY_PLAN).toEqual({ ...RECOMMENDED_PLAN, never: 'sift', stale: 'sift' })
  })

  // 1000 subscriptions, 30 of them watched once each in the last 60 days.
  const events: WatchEvent[] = Array.from({ length: 30 }, (_, i) => ({
    videoId: null,
    channelId: id(i),
    watchedAt: NOW - i * 2 * DAY,
    isShorts: false,
    title: 'v',
  }))
  const st = computeStats(events, subs(1000), { now: NOW })

  it('does not unsubscribe the 970 unwatched channels of a 60-day history up front', () => {
    expect(groupChannels(st.channels).never).toHaveLength(970)
    const plan = planFor(historyDays(st.firstAt, st.now))
    expect(plan).toBe(SHORT_HISTORY_PLAN)
    const out = countBy(planDecisions(st.channels, new Map(), plan, 1))
    expect(out.unsub ?? 0).toBeLessThan(970)
    expect(out.unsub ?? 0).toBe(0)
  })

  it('never judges stale when the history is shorter than staleDays', () => {
    // A last watch older than staleDays implies a history at least that long.
    const short = computeStats(events, subs(1000), {
      now: NOW,
      thresholds: { ...DEFAULT_THRESHOLDS, staleDays: 30 },
    })
    expect(historyDays(short.firstAt, short.now)).toBeGreaterThan(30)
    expect(short.channels.some((c) => c.suggestion === 'stale')).toBe(true)
    const within = computeStats(events, subs(1000), {
      now: NOW,
      thresholds: { ...DEFAULT_THRESHOLDS, staleDays: 90 },
    })
    expect(within.channels.some((c) => c.suggestion === 'stale')).toBe(false)
  })
})

describe('countAuto', () => {
  it('counts the plan-made records among the ids', () => {
    const out = planDecisions(channels, new Map([['n1', rec('n1', 'unsub')]]), RECOMMENDED_PLAN, 1)
    const d = new Map<string, DecisionRecord>([
      ['n1', rec('n1', 'unsub')],
      ...out.map((r) => [r.channelId, r] as const),
    ])
    expect(countAuto(['n1', 's1', 'i1', 'r1'], d)).toBe(2)
    expect(countAuto([], d)).toBe(0)
  })
})
