// Two tabs (or the installed app and a tab) on one IndexedDB: each "tab" is its own copy of the
// modules (vi.resetModules), so each has its own connection, DeckState and tab id, like two pages.
// BroadcastChannel is a fake that holds messages until deliver(), so a test decides when the other
// tab hears about a change (and can act while it has not yet).
import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImportMeta } from '../src/lib/db'
import type { DeckState } from '../src/lib/deck.svelte'
import { ch } from './channel-fixture'

class FakeChannel {
  static open = new Set<FakeChannel>()
  static queue: (() => void)[] = []
  onmessage: ((e: { data: unknown }) => void) | null = null
  constructor(readonly name: string) {
    FakeChannel.open.add(this)
  }
  postMessage(data: unknown): void {
    const copy = structuredClone(data)
    for (const c of FakeChannel.open) {
      if (c !== this && c.name === this.name)
        FakeChannel.queue.push(() => c.onmessage?.({ data: copy }))
    }
  }
  close(): void {
    FakeChannel.open.delete(this)
  }
}

function meta(n: number): ImportMeta {
  return {
    importedAt: 1,
    counts: { total: 0, kept: 0, ads: 0, music: 0, nonWatch: 0, unknownChannel: 0 },
    historyFormat: 'json',
    sources: { history: 'h.json', subscriptions: 's.csv' },
    now: 100,
    firstAt: 1,
    totalWatches365d: 0,
    subscriptionCount: n,
    eventCount: 0,
  }
}

const IDS = ['a', 'b', 'c', 'd']

interface Tab {
  db: typeof import('../src/lib/db')
  unsub: typeof import('../src/lib/unsub-queue')
  deck: DeckState
  /** Reloads started by messages from the other tab, awaited by deliver(). */
  pending: Promise<unknown>[]
}

/** A fresh copy of the modules: a second page on the same IndexedDB. */
async function modules() {
  vi.resetModules()
  const db = await import('../src/lib/db')
  const { DeckState } = await import('../src/lib/deck.svelte')
  const unsub = await import('../src/lib/unsub-queue')
  let sync: typeof import('../src/lib/tab-sync') | null = null
  try {
    sync = await import('../src/lib/tab-sync')
  } catch {
    // Before the fix there is no tab-sync: the tabs never hear from each other.
  }
  return { db, DeckState, unsub, sync }
}

/** Opens a tab the way App.svelte does: load the deck, follow the other tabs' messages. */
async function openTab(): Promise<Tab> {
  const { db, DeckState, unsub, sync } = await modules()
  const deck = await DeckState.load()
  if (!deck) throw new Error('no deck')
  const tab: Tab = { db, unsub, deck, pending: [] }
  sync?.onTabMessage((action) => {
    if (action === 'reload-deck') tab.pending.push(deck.reload())
  })
  return tab
}

/** Delivers the messages posted so far and waits for the reloads they started. */
async function deliver(...tabs: Tab[]): Promise<void> {
  while (FakeChannel.queue.length > 0) FakeChannel.queue.shift()!()
  await Promise.allSettled(tabs.flatMap((t) => t.pending.splice(0)))
}

/** What IndexedDB holds, read over a connection of its own; null when the database is gone. */
async function stored(): Promise<{
  decisions: Record<string, string>
  history: number
  imported: boolean
} | null> {
  const names = (await indexedDB.databases()).map((d) => d.name)
  if (!names.includes('subsift')) return null
  const db = await openDB('subsift')
  try {
    const decisions = Object.fromEntries(
      ((await db.getAll('decisions')) as { channelId: string; decision: string }[]).map((r) => [
        r.channelId,
        r.decision,
      ]),
    )
    return {
      decisions,
      history: await db.count('history'),
      imported: (await db.get('meta', 'import')) !== undefined,
    }
  } finally {
    db.close()
  }
}

const decisionIn = (t: Tab, id: string) => t.deck.decisionOf(id)?.decision

let A: Tab
let B: Tab

beforeEach(async () => {
  vi.stubGlobal('BroadcastChannel', FakeChannel)
  const setup = await modules()
  await setup.db.clearAll()
  await setup.db.saveImport(IDS.map(ch), [], meta(IDS.length))
  A = await openTab()
  B = await openTab()
  FakeChannel.queue = []
})

afterEach(() => {
  // Tabs of earlier tests stop hearing anything.
  FakeChannel.open = new Set()
  FakeChannel.queue = []
  vi.unstubAllGlobals()
})

describe('two tabs on one IndexedDB', () => {
  it('a tab sees a decision the other tab overwrote', async () => {
    // Both show card a; A keeps it, then B (not told yet) unsubscribes it.
    await A.deck.decide('keep')
    await B.deck.decide('unsub')
    expect((await stored())?.decisions.a).toBe('unsub')

    await deliver(A, B)
    expect(decisionIn(A, 'a')).toBe('unsub')
    expect(decisionIn(B, 'a')).toBe('unsub')
    expect(A.deck.current?.channelId).toBe('b')
  })

  it("undo takes back this tab's own decision, not the other tab's newer one", async () => {
    await A.deck.decide('keep') // a
    await deliver(A, B)
    expect(B.deck.current?.channelId).toBe('b')
    await B.deck.decide('unsub') // b, newer than A's
    await deliver(A, B)

    const back = await A.deck.undo()
    expect(back?.channelId).toBe('a')
    expect((await stored())?.decisions).toEqual({ b: 'unsub' })
    await deliver(A, B)
    // Memory equals IndexedDB in both tabs.
    for (const t of [A, B]) {
      expect(decisionIn(t, 'a')).toBeUndefined()
      expect(decisionIn(t, 'b')).toBe('unsub')
    }
    // B can still take back its own.
    expect(B.deck.canUndo).toBe(true)
    expect((await B.deck.undo())?.channelId).toBe('b')
    expect((await stored())?.decisions).toEqual({})
  })

  it('undo leaves a decision alone once the other tab changed it', async () => {
    await A.deck.decide('keep') // a
    await B.deck.decide('unsub') // a again, B not told yet
    await deliver(A, B)

    expect(await A.deck.undo()).toBeNull()
    expect((await stored())?.decisions.a).toBe('unsub')
    await deliver(A, B)
    expect(decisionIn(A, 'a')).toBe('unsub')
    expect(decisionIn(B, 'a')).toBe('unsub')
  })

  it('a channel unsubscribed on YouTube in one tab is locked in the other', async () => {
    await A.deck.decide('unsub') // a
    await deliver(A, B)
    await B.unsub.prepareQueue(['a'])
    await B.unsub.runQueue({
      subscribed: new Set(['a']),
      ids: ['a'],
      sleep: () => Promise.resolve(),
      fetchFn: () =>
        Promise.resolve(
          new Response(JSON.stringify({ version: 1, result: 'done', leftToday: 50 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
    })
    B.deck.markUnsubscribed('a')

    // A has not heard yet: the write itself refuses, and A's screen follows what is stored.
    await A.deck.setDecision('a', 'keep')
    expect((await stored())?.decisions.a).toBe('unsub')
    expect(decisionIn(A, 'a')).toBe('unsub')
    expect(A.deck.isUnsubscribed('a')).toBe(true)

    await deliver(A, B)
    expect(A.deck.isUnsubscribed('a')).toBe(true)
    await A.deck.setDecision('a', null)
    expect((await stored())?.decisions.a).toBe('unsub')
    // Undo cannot take it back either.
    expect(await A.deck.undo()).toBeNull()
    expect((await stored())?.decisions.a).toBe('unsub')
  })

  it('after one tab deletes everything, the other tab cannot bring data back', async () => {
    await A.deck.decide('keep') // a
    await B.deck.decide('unsub') // a
    await deliver(A, B)

    await A.db.clearAll()
    await expect(B.deck.decide('unsub')).rejects.toThrow()
    await deliver(A, B)
    expect(await stored()).toBeNull()
    await expect(B.db.loadImport()).rejects.toThrow()
    expect(await stored()).toBeNull()

    // Importing again starts clean: no decision or history comes back from before.
    await A.db.saveImport(IDS.map(ch), [], meta(IDS.length))
    expect(await stored()).toEqual({ decisions: {}, history: 0, imported: true })
  })
})
