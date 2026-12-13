import { describe, expect, it } from 'vitest'
import type { DecisionRecord } from '../src/lib/db'
import {
  RECOMMENDED_PLAN,
  SIFT_ALL_PLAN,
  groupChannels,
  planDecisions,
  planTotals,
  presetOf,
  sanitizePlan,
} from '../src/lib/sift-plan'
import type { Suggestion } from '../src/lib/types'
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
