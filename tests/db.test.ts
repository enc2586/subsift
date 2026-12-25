import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  clearAll,
  reopenDb,
  getDb,
  getDecisions,
  getSettings,
  loadEvents,
  loadImport,
  putSettings,
  recordDecision,
  saveImport,
  undoLast,
} from '../src/lib/db'
import { DeckState } from '../src/lib/deck.svelte'
import type { WatchEvent } from '../src/lib/types'
import { unsubLinksText } from '../src/lib/export'
import { DEFAULT_THRESHOLDS } from '../src/lib/stats'
import { RECOMMENDED_PLAN } from '../src/lib/sift-plan'
import { ch, makeMeta, rec } from './channel-fixture'
import { failNextWrite, resetWriteFailures } from './helpers/idb-failure'

const historyCount = async () => (await getDb()).count('history')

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
  reopenDb()
})

afterEach(() => {
  resetWriteFailures()
})

describe('db', () => {
  it('returns null before any import', async () => {
    expect(await loadImport()).toBeNull()
    expect(await loadEvents()).toEqual([])
  })

  it('saves and loads an import', async () => {
    const chs = [ch('a'), ch('b')]
    const evs = events(12_345)
    await saveImport(chs, evs, makeMeta(2, evs.length))
    const loaded = await loadImport()
    expect(loaded?.channels.map((c) => c.channelId).sort()).toEqual(['a', 'b'])
    expect(loaded?.meta.eventCount).toBe(12_345)
    expect(await loadEvents()).toEqual(evs)
  })

  it('writes and reads 120k events quickly', async () => {
    const evs = events(120_000)
    let t = performance.now()
    await saveImport([ch('a')], evs, makeMeta(1, evs.length))
    const write = performance.now() - t
    t = performance.now()
    const back = await loadEvents()
    const read = performance.now() - t
    console.log(`120k events: write ${write.toFixed(0)}ms, read ${read.toFixed(0)}ms`)
    expect(back).toHaveLength(120_000)
    expect(back[119_999]).toEqual(evs[119_999])
    expect(write).toBeLessThan(5000)
  }, 30_000)

  it('records, updates and removes decisions', async () => {
    const a1 = rec('a', 'keep', 1)
    const b1 = rec('b', 'skip', 2)
    const a2 = rec('a', 'unsub', 3)
    await recordDecision('a', a1, { channelId: 'a', prev: null, next: a1 })
    await recordDecision('b', b1, { channelId: 'b', prev: null, next: b1 })
    await recordDecision('a', a2, { channelId: 'a', prev: a1, next: a2 })
    await recordDecision('b', null, { channelId: 'b', prev: b1, next: null })
    const d = await getDecisions()
    expect([...d.keys()]).toEqual(['a'])
    expect(d.get('a')).toEqual(a2)
  })

  it('undoLast restores decisions in LIFO order', async () => {
    const a = rec('a', 'keep', 1)
    const b1 = rec('b', 'keep', 1)
    const b2 = rec('b', 'unsub', 2)
    const c = rec('c', 'keep', 3)
    await recordDecision('a', a, { channelId: 'a', prev: null, next: a })
    await recordDecision('b', b1, { channelId: 'b', prev: null, next: b1 })
    await recordDecision('b', b2, { channelId: 'b', prev: b1, next: b2 })
    await recordDecision('c', c, { channelId: 'c', prev: null, next: c })
    expect(await historyCount()).toBe(4)
    expect((await undoLast(() => false)).entry?.channelId).toBe('c')
    expect((await undoLast(() => false)).entry?.channelId).toBe('b')
    expect((await getDecisions()).get('b')).toEqual(b1)
    expect((await undoLast(() => false)).entry?.channelId).toBe('b')
    expect((await undoLast(() => false)).entry?.channelId).toBe('a')
    expect((await undoLast(() => false)).entry).toBeNull()
    expect(await historyCount()).toBe(0)
    expect((await getDecisions()).size).toBe(0)
  })

  it('saveImport keeps decisions for present channels and drops the rest', async () => {
    await saveImport([ch('a'), ch('b'), ch('c')], [], makeMeta(3))
    const keep = rec('a', 'keep', 1)
    const gone = rec('c', 'unsub', 2)
    await recordDecision('a', keep, { channelId: 'a', prev: null, next: keep })
    await recordDecision('c', gone, { channelId: 'c', prev: null, next: gone })

    await saveImport([ch('a'), ch('b')], events(10), makeMeta(2, 10))
    const d = await getDecisions()
    expect([...d.keys()]).toEqual(['a'])
    expect(await historyCount()).toBe(1)
    expect((await undoLast(() => false)).entry?.channelId).toBe('a')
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
    const old: Partial<typeof DEFAULT_SETTINGS> = { ...DEFAULT_SETTINGS, sortMode: 'name' }
    delete old.haptics
    await (await getDb()).put('settings', old as typeof DEFAULT_SETTINGS, 'settings')
    const s = await getSettings()
    expect(s.haptics).toBe(DEFAULT_SETTINGS.haptics)
    expect(s.sortMode).toBe('name')
  })

  it('drops the API key and OAuth client ID that older versions stored', async () => {
    const old = {
      ...DEFAULT_SETTINGS,
      apiKey: 'test-key',
      oauthClientId: 'old-client',
      sortMode: 'name' as const,
    }
    await (await getDb()).put('settings', old as typeof DEFAULT_SETTINGS, 'settings')
    const s = await getSettings()
    expect(s).toEqual({ ...DEFAULT_SETTINGS, sortMode: 'name' })
    expect('apiKey' in s).toBe(false)
    expect('oauthClientId' in s).toBe(false)
  })

  it('clearAll empties everything', async () => {
    await saveImport([ch('a')], events(10), makeMeta(1, 10))
    const a1 = rec('a', 'keep', 1)
    await recordDecision('a', a1, { channelId: 'a', prev: null, next: a1 })
    await putSettings({ ...DEFAULT_SETTINGS, sortMode: 'name' })
    await clearAll()
    // Nothing reopens (and so recreates) the database until a new import...
    const a2 = rec('a', 'keep', 2)
    await expect(
      recordDecision('a', a2, { channelId: 'a', prev: null, next: a2 }),
    ).rejects.toThrow()
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain('subsift')
    // ...or until asked to.
    reopenDb()
    expect(await loadImport()).toBeNull()
    expect(await loadEvents()).toEqual([])
    expect((await getDecisions()).size).toBe(0)
    expect(await historyCount()).toBe(0)
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS)
  })
})

describe('DeckState', () => {
  const ids = ['a', 'b', 'c', 'd']
  const setup = async () => {
    await saveImport(ids.map(ch), [], makeMeta(4))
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
    expect(await historyCount()).toBe(0)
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
    await saveImport(chs, [], makeMeta(chs.length))
    const deck = await DeckState.load()
    if (!deck) throw new Error('no deck')
    return deck
  }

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
    expect(await historyCount()).toBe(0)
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
    await saveImport(chs, [], makeMeta(4, 0, { now }))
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

describe('DeckState when a write fails', () => {
  const ids = ['a', 'b', 'c', 'd']
  const loadDeck = async () => {
    await saveImport(ids.map(ch), [], makeMeta(4))
    const deck = await DeckState.load()
    if (!deck) throw new Error('no deck')
    return deck
  }
  const full = () => new DOMException('full', 'QuotaExceededError')
  const order = (d: DeckState) => [d.current?.channelId, ...d.upcoming.map((c) => c.channelId)]
  /** Memory equals what a fresh load from the database would show. */
  const expectSameAsDb = async (deck: DeckState) => {
    const db = await getDecisions()
    expect(new Map(deck.decisions)).toEqual(db)
    expect(deck.canUndo).toBe((await historyCount()) > 0)
    const fresh = await DeckState.load()
    expect(fresh?.counts).toEqual(deck.counts)
  }

  it('a failed write leaves memory and the database the same', async () => {
    const deck = await loadDeck()
    failNextWrite(full())
    await expect(deck.setDecision('a', 'unsub')).rejects.toThrow('full')
    expect(deck.decisions.get('a')).toBeUndefined()
    expect((await getDecisions()).get('a')).toBeUndefined()
    expect(deck.canUndo).toBe(false)
    expect(await historyCount()).toBe(0)
    await expectSameAsDb(deck)
  })

  it('a failed history write takes the decision back too', async () => {
    const deck = await loadDeck()
    failNextWrite(full(), 'history')
    await expect(deck.setDecision('a', 'unsub')).rejects.toThrow('full')
    expect(deck.decisionOf('a')).toBeUndefined()
    expect((await getDecisions()).get('a')).toBeUndefined()
    expect(deck.canUndo).toBe(false)
    expect(await historyCount()).toBe(0)
  })

  it('a failed swipe brings the card back and later swipes still save', async () => {
    const deck = await loadDeck()
    await deck.decide('keep') // a
    failNextWrite(full())
    await expect(deck.decide('unsub')).rejects.toThrow('full') // b
    expect(deck.current?.channelId).toBe('b')
    expect(deck.decisionOf('b')).toBeUndefined()
    await expectSameAsDb(deck)
    await deck.decide('unsub')
    expect((await getDecisions()).get('b')?.decision).toBe('unsub')
    expect((await deck.undo())?.channelId).toBe('b')
    expect((await deck.undo())?.channelId).toBe('a')
    expect(deck.canUndo).toBe(false)
  })

  it('a failure while later writes are queued ends with memory equal to the database', async () => {
    const deck = await loadDeck()
    failNextWrite(full())
    const first = deck.decide('keep') // a: fails
    const second = deck.decide('unsub') // b: saved
    await expect(first).rejects.toThrow('full')
    await second
    expect(deck.decisionOf('a')).toBeUndefined()
    expect(deck.decisionOf('b')?.decision).toBe('unsub')
    expect(order(deck)[0]).toBe('a')
    await expectSameAsDb(deck)
  })

  it('a failed undo keeps the decision and its history entry', async () => {
    const deck = await loadDeck()
    await deck.decide('keep') // a
    await deck.decide('unsub') // b
    failNextWrite(full(), 'decisions')
    await expect(deck.undo()).rejects.toThrow('full')
    expect(await historyCount()).toBe(2)
    expect((await getDecisions()).get('b')?.decision).toBe('unsub')
    expect(deck.decisionOf('b')?.decision).toBe('unsub')
    expect(deck.canUndo).toBe(true)
    await expectSameAsDb(deck)
    expect((await deck.undo())?.channelId).toBe('b')
    expect((await deck.undo())?.channelId).toBe('a')
    expect(deck.canUndo).toBe(false)
  })

  for (const mode of ['replace', 'merge'] as const) {
    it(`a failed importDecisions (${mode}) keeps the old decisions and the undo history`, async () => {
      const deck = await loadDeck()
      await deck.decide('keep') // a
      failNextWrite(full())
      await expect(
        deck.importDecisions([{ channelId: 'b', decision: 'unsub', at: 5 }], mode),
      ).rejects.toThrow('full')
      expect([...deck.decisions.keys()]).toEqual(['a'])
      expect([...(await getDecisions()).keys()]).toEqual(['a'])
      expect(deck.canUndo).toBe(true)
      expect(await historyCount()).toBe(1)
      await expectSameAsDb(deck)
    })
  }

  it('a failed applyPlan decides nothing', async () => {
    const deck = await loadDeck()
    failNextWrite(full())
    const plan = { ...RECOMMENDED_PLAN, never: 'unsub' } as const
    await expect(deck.applyPlan(plan)).rejects.toThrow('full')
    expect(deck.decisions.size).toBe(0)
    expect((await getDecisions()).size).toBe(0)
    expect(deck.counts.remaining).toBe(4)
    await expectSameAsDb(deck)
  })

  it('a channel unsubscribed on YouTube stays locked after a failed write', async () => {
    const deck = await loadDeck()
    await deck.decide('unsub') // a
    deck.markUnsubscribed('a')
    failNextWrite(full())
    await expect(deck.setDecision('b', 'keep')).rejects.toThrow('full')
    expect(deck.isUnsubscribed('a')).toBe(true)
    await deck.setDecision('a', 'keep')
    expect(deck.decisionOf('a')?.decision).toBe('unsub')
    expect(await deck.undo()).toBeNull()
  })

  it('reload picks up decisions written to the database by someone else', async () => {
    const deck = await loadDeck()
    await deck.decide('keep') // a
    const db = await getDb()
    await db.put('decisions', rec('c', 'unsub', 9))
    await db.delete('decisions', 'a')
    await deck.reload()
    expect(deck.decisionOf('a')).toBeUndefined()
    expect(deck.decisionOf('c')?.decision).toBe('unsub')
    expect(order(deck)).toEqual(['a', 'b', 'd'])
    await expectSameAsDb(deck)
  })
})
