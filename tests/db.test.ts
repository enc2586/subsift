import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  clearAll,
  deleteDecision,
  getDb,
  getDecisions,
  getSettings,
  historySize,
  loadEvents,
  loadImport,
  popHistory,
  pushHistory,
  putDecision,
  putSettings,
  saveImport,
} from '../src/lib/db'
import type { ImportMeta } from '../src/lib/db'
import { DeckState } from '../src/lib/deck.svelte'
import type { WatchEvent } from '../src/lib/types'
import { unsubLinksText } from '../src/lib/export'
import { DEFAULT_THRESHOLDS } from '../src/lib/stats'
import { ch } from './channel-fixture'

function meta(n: number, eventCount = 0): ImportMeta {
  return {
    importedAt: 1,
    counts: {
      total: eventCount,
      kept: eventCount,
      ads: 0,
      music: 0,
      nonWatch: 0,
      unknownChannel: 0,
    },
    historyFormat: 'json',
    sources: { history: 'h.json', subscriptions: 's.csv' },
    now: 100,
    firstAt: 1,
    totalWatches365d: eventCount,
    subscriptionCount: n,
    eventCount,
  }
}

const events = (n: number): WatchEvent[] =>
  Array.from({ length: n }, (_, i) => ({
    videoId: `v${i}`,
    channelId: `UC${i % 50}`,
    watchedAt: i,
    isShorts: i % 3 === 0,
    title: `title ${i}`,
  }))

beforeEach(async () => {
  await clearAll()
})

describe('db', () => {
  it('returns null before any import', async () => {
    expect(await loadImport()).toBeNull()
    expect(await loadEvents()).toEqual([])
  })

  it('saves and loads an import', async () => {
    const chs = [ch('a'), ch('b')]
    const evs = events(12_345)
    await saveImport(chs, evs, meta(2, evs.length))
    const loaded = await loadImport()
    expect(loaded?.channels.map((c) => c.channelId).sort()).toEqual(['a', 'b'])
    expect(loaded?.meta.eventCount).toBe(12_345)
    expect(await loadEvents()).toEqual(evs)
  })

  it('writes and reads 120k events quickly', async () => {
    const evs = events(120_000)
    let t = performance.now()
    await saveImport([ch('a')], evs, meta(1, evs.length))
    const write = performance.now() - t
    t = performance.now()
    const back = await loadEvents()
    const read = performance.now() - t
    console.log(`120k events: write ${write.toFixed(0)}ms, read ${read.toFixed(0)}ms`)
    expect(back).toHaveLength(120_000)
    expect(back[119_999]).toEqual(evs[119_999])
    expect(write).toBeLessThan(5000)
  })

  it('round-trips decisions', async () => {
    await putDecision({ channelId: 'a', decision: 'keep', at: 1 })
    await putDecision({ channelId: 'b', decision: 'skip', at: 2 })
    await putDecision({ channelId: 'a', decision: 'unsub', at: 3 })
    await deleteDecision('b')
    const d = await getDecisions()
    expect([...d.keys()]).toEqual(['a'])
    expect(d.get('a')).toEqual({ channelId: 'a', decision: 'unsub', at: 3 })
  })

  it('history is LIFO', async () => {
    const r = (id: string, at: number) => ({ channelId: id, decision: 'keep' as const, at })
    await pushHistory({ channelId: 'a', prev: null, next: r('a', 1) })
    await pushHistory({ channelId: 'b', prev: r('b', 1), next: r('b', 2) })
    await pushHistory({ channelId: 'c', prev: null, next: r('c', 3) })
    expect(await historySize()).toBe(3)
    expect((await popHistory())?.channelId).toBe('c')
    expect((await popHistory())?.channelId).toBe('b')
    expect((await popHistory())?.channelId).toBe('a')
    expect(await popHistory()).toBeNull()
    expect(await historySize()).toBe(0)
  })

  it('saveImport keeps decisions for present channels and drops the rest', async () => {
    await saveImport([ch('a'), ch('b'), ch('c')], [], meta(3))
    const keep = { channelId: 'a', decision: 'keep' as const, at: 1 }
    const gone = { channelId: 'c', decision: 'unsub' as const, at: 2 }
    await putDecision(keep)
    await putDecision(gone)
    await pushHistory({ channelId: 'a', prev: null, next: keep })
    await pushHistory({ channelId: 'c', prev: null, next: gone })

    await saveImport([ch('a'), ch('b')], events(10), meta(2, 10))
    const d = await getDecisions()
    expect([...d.keys()]).toEqual(['a'])
    expect(await historySize()).toBe(1)
    expect((await popHistory())?.channelId).toBe('a')
    expect((await loadImport())?.channels).toHaveLength(2)
    expect(await loadEvents()).toHaveLength(10)
  })

  it('returns default settings and persists changes', async () => {
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS)
    const s = { ...DEFAULT_SETTINGS, sortMode: 'name' as const, includeMusic: true }
    await putSettings(s)
    expect(await getSettings()).toEqual(s)
  })

  it('fills fields added later into settings saved by an older version', async () => {
    const old: Partial<typeof DEFAULT_SETTINGS> = { ...DEFAULT_SETTINGS, oauthClientId: 'c' }
    delete old.haptics
    await (await getDb()).put('settings', old as typeof DEFAULT_SETTINGS, 'settings')
    const s = await getSettings()
    expect(s.haptics).toBe(DEFAULT_SETTINGS.haptics)
    expect(s.oauthClientId).toBe('c')
  })

  it('drops the API key that older versions stored', async () => {
    const old = { ...DEFAULT_SETTINGS, apiKey: 'test-key', sortMode: 'name' as const }
    await (await getDb()).put('settings', old as typeof DEFAULT_SETTINGS, 'settings')
    const s = await getSettings()
    expect(s).toEqual({ ...DEFAULT_SETTINGS, sortMode: 'name' })
    expect('apiKey' in s).toBe(false)
  })

  it('clearAll empties everything', async () => {
    await saveImport([ch('a')], events(10), meta(1, 10))
    await putDecision({ channelId: 'a', decision: 'keep', at: 1 })
    await pushHistory({ channelId: 'a', prev: null, next: null })
    await putSettings({ ...DEFAULT_SETTINGS, sortMode: 'name' })
    await clearAll()
    expect(await loadImport()).toBeNull()
    expect(await loadEvents()).toEqual([])
    expect((await getDecisions()).size).toBe(0)
    expect(await historySize()).toBe(0)
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS)
  })
})

describe('DeckState', () => {
  const ids = ['a', 'b', 'c', 'd']
  const setup = async () => {
    await saveImport(ids.map(ch), [], meta(4))
    const deck = await DeckState.load()
    if (!deck) throw new Error('no deck')
    return deck
  }
  const order = (d: DeckState) => [d.current?.channelId, ...d.upcoming.map((c) => c.channelId)]

  it('load returns null without an import', async () => {
    expect(await DeckState.load()).toBeNull()
  })

  it('decides keep/unsub/skip; skip goes to the end', async () => {
    const deck = await setup()
    expect(deck.current?.channelId).toBe('a')
    expect(deck.upcoming.map((c) => c.channelId)).toEqual(['b', 'c'])
    await deck.decide('skip')
    expect(order(deck)).toEqual(['b', 'c', 'd'])
    await deck.decide('keep')
    await deck.decide('unsub')
    expect(order(deck)).toEqual(['d', 'a'])
    expect(deck.counts).toEqual({ total: 4, keep: 1, unsub: 1, skip: 1, decided: 2, remaining: 2 })
    await deck.decide('skip')
    expect(order(deck)).toEqual(['a', 'd'])
    await deck.decide('keep')
    await deck.decide('keep')
    expect(deck.done).toBe(true)
    expect(deck.current).toBeNull()
    await deck.decide('keep')
    expect(deck.counts.decided).toBe(4)
  })

  it('undoes all the way back to the first decision', async () => {
    const deck = await setup()
    expect(deck.canUndo).toBe(false)
    await deck.decide('keep')
    await deck.decide('skip')
    await deck.decide('unsub')
    await deck.decide('keep')
    expect(deck.done).toBe(false)
    expect((await deck.undo())?.channelId).toBe('d')
    expect(deck.current?.channelId).toBe('d')
    expect((await deck.undo())?.channelId).toBe('c')
    expect((await deck.undo())?.channelId).toBe('b')
    expect(order(deck)).toEqual(['b', 'c', 'd'])
    expect((await deck.undo())?.channelId).toBe('a')
    expect(order(deck)).toEqual(['a', 'b', 'c'])
    expect(deck.canUndo).toBe(false)
    expect(await deck.undo()).toBeNull()
    expect(deck.counts.decided).toBe(0)
    expect(await historySize()).toBe(0)
  })

  it('resumes at the same card after reload and undo still works', async () => {
    const deck = await setup()
    await deck.decide('keep')
    await deck.decide('skip')
    await deck.decide('unsub')
    const before = order(deck)
    const reloaded = await DeckState.load()
    expect(reloaded && order(reloaded)).toEqual(before)
    expect(reloaded?.canUndo).toBe(true)
    expect(reloaded?.counts).toEqual(deck.counts)
    expect((await reloaded?.undo())?.channelId).toBe('c')
    expect((await reloaded?.undo())?.channelId).toBe('b')
    expect((await reloaded?.undo())?.channelId).toBe('a')
    expect(reloaded?.canUndo).toBe(false)
    expect(reloaded?.current?.channelId).toBe('a')
  })

  it('setDecision changes or removes a decision and records history', async () => {
    const deck = await setup()
    await deck.decide('keep')
    await deck.decide('unsub')
    await deck.setDecision('a', 'unsub')
    expect(deck.decisionOf('a')?.decision).toBe('unsub')
    await deck.setDecision('b', null)
    expect(deck.decisionOf('b')).toBeUndefined()
    expect(deck.current?.channelId).toBe('b')
    expect((await getDecisions()).has('b')).toBe(false)
    await deck.undo()
    expect(deck.decisionOf('b')?.decision).toBe('unsub')
    await deck.undo()
    expect(deck.decisionOf('a')?.decision).toBe('keep')
  })

  it('resort rebuilds the queue', async () => {
    const deck = await setup()
    await deck.decide('keep')
    deck.resort('name')
    expect(deck.channels.map((c) => c.channelId)).toEqual(ids)
    expect(order(deck)).toEqual(['b', 'c', 'd'])
  })
})

describe('DeckState import/export/thresholds', () => {
  const ids = ['a', 'b', 'c', 'd']
  const setup = async (chs = ids.map(ch)) => {
    await saveImport(chs, [], meta(chs.length))
    const deck = await DeckState.load()
    if (!deck) throw new Error('no deck')
    return deck
  }
  const rec = (id: string, decision: 'keep' | 'unsub' | 'skip', at: number) => ({
    channelId: id,
    decision,
    at,
  })

  it('importDecisions merges, counts ignored, persists, clears history', async () => {
    const deck = await setup()
    await deck.decide('keep')
    await deck.decide('unsub')
    expect(deck.canUndo).toBe(true)
    const res = await deck.importDecisions(
      [rec('b', 'keep', 50), rec('c', 'unsub', 60), rec('zz', 'keep', 1)],
      'merge',
    )
    expect(res).toEqual({ applied: 2, ignored: 1 })
    expect(deck.canUndo).toBe(false)
    expect(await historySize()).toBe(0)
    expect(deck.decisionOf('a')?.decision).toBe('keep')
    expect(deck.decisionOf('b')?.decision).toBe('keep')
    expect(deck.current?.channelId).toBe('d')
    const reloaded = await DeckState.load()
    expect(reloaded?.decisions.size).toBe(3)
    expect(reloaded?.decisionOf('c')).toEqual(rec('c', 'unsub', 60))
    expect(reloaded?.canUndo).toBe(false)
  })

  it('importDecisions replace drops existing decisions', async () => {
    const deck = await setup()
    await deck.decide('keep')
    await deck.decide('keep')
    const res = await deck.importDecisions([rec('d', 'unsub', 9)], 'replace')
    expect(res).toEqual({ applied: 1, ignored: 0 })
    expect([...deck.decisions.keys()]).toEqual(['d'])
    expect(deck.current?.channelId).toBe('a')
    const persisted = await getDecisions()
    expect([...persisted.keys()]).toEqual(['d'])
  })

  it('applyThresholds changes suggestions and order, persists, keeps decided cards out', async () => {
    const now = 100 * 86_400_000
    const mk = (id: string, watches365d: number, last: number) => {
      const c = ch(id)
      c.stats = {
        ...c.stats,
        totalWatches: watches365d,
        watches365d,
        lastWatchedAt: last,
        rank365d: 99,
      }
      c.suggestion = watches365d <= 2 ? 'rare' : 'neutral'
      return c
    }
    const chs = [mk('a', 1, now - 1), mk('b', 3, now - 2), mk('c', 5, now - 3), mk('d', 2, now - 4)]
    await saveImport(chs, [], { ...meta(4), now })
    const deck = await DeckState.load()
    if (!deck) throw new Error('no deck')
    expect(deck.channels.map((c) => c.suggestion)).toEqual(['rare', 'rare', 'neutral', 'neutral'])
    await deck.decide('keep') // decides the current first card
    const decided = deck.channels.find((c) => deck.decisionOf(c.channelId))?.channelId
    await deck.applyThresholds({ ...DEFAULT_THRESHOLDS, rareMax: 4 })
    const bySug = Object.fromEntries(deck.channels.map((c) => [c.channelId, c.suggestion]))
    expect(bySug).toEqual({ a: 'rare', b: 'rare', c: 'neutral', d: 'rare' })
    expect(deck.channels.slice(0, 3).every((c) => c.suggestion === 'rare')).toBe(true)
    expect(deck.channels[3]?.channelId).toBe('c')
    expect(deck.counts.remaining).toBe(3)
    expect(deck.current?.channelId).not.toBe(decided)
    expect(deck.decisionOf(decided ?? '')?.decision).toBe('keep')
    const reloaded = await DeckState.load()
    expect(reloaded?.channels.map((c) => c.channelId)).toEqual(
      deck.channels.map((c) => c.channelId),
    )
    expect(reloaded?.channels.find((c) => c.channelId === 'd')?.suggestion).toBe('rare')
  })

  it('link export equals exactly the unsub set after undo and setDecision changes', async () => {
    const deck = await setup()
    await deck.decide('unsub') // a
    await deck.decide('unsub') // b
    await deck.decide('keep') // c
    await deck.decide('unsub') // d
    await deck.undo() // d undecided again
    await deck.setDecision('a', 'keep')
    await deck.setDecision('c', 'unsub')
    await deck.setDecision('d', 'unsub')
    await deck.setDecision('d', null)
    await deck.undo() // d -> unsub again
    const expected = ids.filter((id) => deck.decisionOf(id)?.decision === 'unsub')
    expect(expected).toEqual(['b', 'c', 'd'])
    const lines = unsubLinksText(deck.channels, deck.decisions).trim().split('\n')
    expect(lines.slice().sort()).toEqual(
      expected.map((id) => `https://www.youtube.com/channel/${id}`).sort(),
    )
    expect(deck.unsubscribed.map((c) => c.channelId).sort()).toEqual(expected)
    const reloaded = await DeckState.load()
    expect(reloaded && unsubLinksText(reloaded.channels, reloaded.decisions)).toBe(
      unsubLinksText(deck.channels, deck.decisions),
    )
  })
})
