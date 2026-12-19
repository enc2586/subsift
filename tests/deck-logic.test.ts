import { describe, expect, it } from 'vitest'
import type { DecisionRecord } from '../src/lib/db'
import { buildQueue, countDecisions, mergeQueue } from '../src/lib/deck-logic'
import { ch } from './channel-fixture'

const rec = (channelId: string, decision: DecisionRecord['decision'], at: number) => ({
  channelId,
  decision,
  at,
})

describe('buildQueue', () => {
  const sorted = ['a', 'b', 'c', 'd', 'e'].map(ch)

  it('keeps sorted order when nothing is decided', () => {
    expect(buildQueue(sorted, new Map())).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('drops keep/unsub, puts skipped last ordered by skip time', () => {
    const d = new Map([
      ['a', rec('a', 'skip', 30)],
      ['b', rec('b', 'keep', 5)],
      ['c', rec('c', 'skip', 10)],
      ['d', rec('d', 'unsub', 6)],
    ])
    expect(buildQueue(sorted, d)).toEqual(['e', 'c', 'a'])
  })

  it('ignores decisions for unknown channels', () => {
    expect(buildQueue(sorted, new Map([['zz', rec('zz', 'keep', 1)]]))).toHaveLength(5)
  })

  it('is empty when everything is decided', () => {
    const d = new Map(sorted.map((c) => [c.channelId, rec(c.channelId, 'keep', 1)]))
    expect(buildQueue(sorted, d)).toEqual([])
  })
})

describe('mergeQueue', () => {
  it('keeps queued cards in their order and puts cards that came back first', () => {
    expect(mergeQueue(['c', 'a', 'd'], ['a', 'b', 'c', 'd'])).toEqual(['b', 'c', 'a', 'd'])
  })

  it('drops cards that are no longer to show', () => {
    expect(mergeQueue(['a', 'b', 'c'], ['c', 'a'])).toEqual(['a', 'c'])
    expect(mergeQueue(['a'], [])).toEqual([])
  })
})

describe('countDecisions', () => {
  it('counts each kind', () => {
    const d = new Map([
      ['a', rec('a', 'keep', 1)],
      ['b', rec('b', 'unsub', 2)],
      ['c', rec('c', 'unsub', 3)],
      ['d', rec('d', 'skip', 4)],
    ])
    expect(countDecisions(6, d)).toEqual({
      total: 6,
      keep: 1,
      unsub: 2,
      skip: 1,
      decided: 3,
      remaining: 3,
    })
  })

  it('handles empty', () => {
    expect(countDecisions(0, new Map())).toEqual({
      total: 0,
      keep: 0,
      unsub: 0,
      skip: 0,
      decided: 0,
      remaining: 0,
    })
  })
})
