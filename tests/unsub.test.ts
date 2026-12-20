import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { clearAll, getDb, getDecisions, historySize, reopenDb, saveImport } from '../src/lib/db'
import type { ImportMeta, UnsubQueueItem } from '../src/lib/db'
import { DeckState } from '../src/lib/deck.svelte'
import {
  NOTE_NOT_SUBSCRIBED,
  countQueue,
  getQueue,
  orderedIds,
  prepareQueue,
  quotaDay,
  resetFailed,
  runQueue,
} from '../src/lib/unsub-queue'
import type { RunOptions } from '../src/lib/unsub-queue'
import {
  YouTubeApiError,
  deleteSubscription,
  estimateQuota,
  listMySubscriptions,
} from '../src/lib/youtube-oauth'
import type { FetchFn } from '../src/lib/youtube-oauth'
import { ch } from './channel-fixture'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
/** What our server (cloud/unsub.ts) answers. */
const ok = (result: 'done' | 'not_subscribed' = 'done') =>
  json(200, { version: 1, result, leftToday: 50 })
const apiError = (status: number, error: string, reason?: string) =>
  json(status, { version: 1, error, ...(reason ? { reason } : {}) })

interface Call {
  path: string
  method: string
  body: unknown
}

/** fetch mock: `handler` gets each call; all calls are recorded. */
function mockFetch(handler: (c: Call, n: number) => Response | Promise<Response>) {
  const calls: Call[] = []
  const fn: FetchFn = async (input, init) => {
    const c: Call = {
      path: input,
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    }
    calls.push(c)
    return handler(c, calls.length)
  }
  return { fn, calls }
}

const channelOf = (c: Call) => (c.body as { channelId?: string } | undefined)?.channelId
const noSleep = () => Promise.resolve()

function meta(n: number): ImportMeta {
  return {
    importedAt: 1,
    counts: { total: 0, kept: 0, ads: 0, music: 0, nonWatch: 0, unknownChannel: 0, badDate: 0 },
    historyFormat: 'json',
    sources: { history: 'h.json', subscriptions: 's.csv' },
    now: 100,
    firstAt: 1,
    totalWatches365d: 0,
    subscriptionCount: n,
    eventCount: 0,
  }
}

const statusOf = async () =>
  Object.fromEntries((await getQueue()).map((r) => [r.channelId, r.status]))

beforeEach(async () => {
  await clearAll()
  reopenDb()
})

describe('youtube-oauth (through the server)', () => {
  it('listMySubscriptions posts to the server and answers the channel ids', async () => {
    const { fn, calls } = mockFetch(() => json(200, { version: 1, channelIds: ['UCa', 'UCb'] }))
    expect([...(await listMySubscriptions(fn))]).toEqual(['UCa', 'UCb'])
    expect(calls).toEqual([{ path: 'api/v1/unsub/subscriptions', method: 'POST', body: {} }])
  })

  it('deleteSubscription sends the channel id only', async () => {
    const { fn, calls } = mockFetch(() => ok())
    expect(await deleteSubscription('UCa', fn)).toBe('done')
    expect(calls).toEqual([
      { path: 'api/v1/unsub/delete', method: 'POST', body: { channelId: 'UCa' } },
    ])
    expect(await deleteSubscription('UCa', mockFetch(() => ok('not_subscribed')).fn)).toBe(
      'not_subscribed',
    )
  })

  it.each([
    [503, 'quota', 'quotaExceeded', false],
    [429, 'account_limit', 'accountLimit', false],
    [429, 'rate_limited', 'rateLimitExceeded', true],
    [401, 'auth', 'authError', false],
    [409, 'not_listed', 'authError', false],
    [502, 'backend', 'backendError', true],
    [403, 'forbidden', 'other', false],
  ] as const)('delete %i %s → %s (transient %s)', async (status, code, reason, transient) => {
    const { fn } = mockFetch(() => apiError(status, code, 'subscriptionForbidden'))
    const err = await deleteSubscription('UCa', fn).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(YouTubeApiError)
    const e = err as YouTubeApiError
    expect(e.reason).toBe(reason)
    expect(e.status).toBe(status)
    expect(e.transient).toBe(transient)
  })

  it('classifies non-JSON bodies and network failures', async () => {
    const { fn } = mockFetch(() => new Response('<html>', { status: 502 }))
    await expect(deleteSubscription('UCa', fn)).rejects.toMatchObject({ reason: 'backendError' })
    const gone = mockFetch(() => new Response('<html>', { status: 401 }))
    await expect(deleteSubscription('UCa', gone.fn)).rejects.toMatchObject({ reason: 'authError' })
    const offline: FetchFn = () => Promise.reject(new TypeError('Failed to fetch'))
    await expect(deleteSubscription('UCa', offline)).rejects.toMatchObject({
      reason: 'networkError',
      transient: true,
    })
  })

  it('estimates quota: list pages + 50 per delete', () => {
    expect(estimateQuota(120, 3)).toBe(3 + 150)
    expect(estimateQuota(0, 1)).toBe(51)
  })
})

describe('prepareQueue', () => {
  it('adds pending rows once, keeps done/failed, drops pending rows no longer unsub', async () => {
    await prepareQueue(['a', 'b', 'c'])
    await prepareQueue(['a', 'b', 'c'])
    expect(await statusOf()).toEqual({ a: 'pending', b: 'pending', c: 'pending' })

    const db = await getDb()
    await db.put('unsubQueue', { channelId: 'a', status: 'done' })
    await db.put('unsubQueue', { channelId: 'b', status: 'failed', error: 'x' })

    await prepareQueue(['b', 'd'])
    // a stays done even though it is no longer listed; c (pending) is dropped; d is added.
    expect(await statusOf()).toEqual({ a: 'done', b: 'failed', d: 'pending' })
    await prepareQueue(['b', 'd'])
    expect(countQueue(await getQueue())).toEqual({ pending: 1, done: 1, failed: 1, total: 3 })

    await resetFailed(['b', 'a'])
    expect(await statusOf()).toEqual({ a: 'done', b: 'pending', d: 'pending' })
    expect(orderedIds(await getQueue(), ['d', 'b'])).toEqual(['d', 'b'])
  })
})

describe('runQueue', () => {
  const subscribed = new Set(['a', 'b', 'c'])
  const run = (o: Partial<RunOptions> & Pick<RunOptions, 'fetchFn' | 'ids'>) =>
    runQueue({ subscribed, sleep: noSleep, ...o })

  it('unsubscribes sequentially in the given order and marks rows done', async () => {
    await prepareQueue(['a', 'b', 'c'])
    const { fn, calls } = mockFetch(() => ok())
    const seen: string[] = []
    const res = await run({
      fetchFn: fn,
      ids: ['c', 'a', 'b'],
      onProgress: (r, ph) => seen.push(`${ph}:${r.channelId}:${r.status}`),
    })
    expect(res).toMatchObject({ outcome: 'completed', done: 3, failed: 0, remaining: 0 })
    expect(calls.map(channelOf)).toEqual(['c', 'a', 'b'])
    expect(seen.slice(0, 2)).toEqual(['working:c:pending', 'saved:c:done'])
    const rows = await getQueue()
    expect(rows.every((r) => r.status === 'done' && r.updatedAt && !r.error)).toBe(true)
    // A second run skips done rows: no requests.
    const again = mockFetch(() => ok())
    await run({ fetchFn: again.fn, ids: ['a', 'b', 'c'] })
    expect(again.calls).toHaveLength(0)
  })

  it('not subscribed (by the list or by the server) counts as done with a note', async () => {
    await prepareQueue(['a', 'zz'])
    const { fn, calls } = mockFetch(() => ok('not_subscribed'))
    const res = await run({ fetchFn: fn, ids: ['a', 'zz'] })
    expect(res).toMatchObject({ outcome: 'completed', done: 2, failed: 0 })
    expect(calls).toHaveLength(1) // zz is not in the list: no request at all
    const rows = new Map((await getQueue()).map((r) => [r.channelId, r]))
    expect(rows.get('a')).toMatchObject({ status: 'done', error: NOTE_NOT_SUBSCRIBED })
    expect(rows.get('zz')).toMatchObject({ status: 'done', error: NOTE_NOT_SUBSCRIBED })
  })

  it('retries transient errors with exponential backoff, then succeeds', async () => {
    await prepareQueue(['a'])
    const { fn, calls } = mockFetch((_, n) =>
      n === 1 ? apiError(502, 'backend') : n === 2 ? apiError(429, 'rate_limited') : ok(),
    )
    const waits: number[] = []
    const res = await run({
      fetchFn: fn,
      ids: ['a'],
      backoffMs: 100,
      sleep: (ms) => {
        waits.push(ms)
        return Promise.resolve()
      },
    })
    expect(res).toMatchObject({ outcome: 'completed' })
    expect(calls).toHaveLength(3)
    expect(waits).toEqual([100, 200])
    expect(await statusOf()).toEqual({ a: 'done' })
  })

  it('marks a row failed after 3 transient failures and continues', async () => {
    await prepareQueue(['a', 'b'])
    const { fn, calls } = mockFetch((c) => (channelOf(c) === 'a' ? apiError(502, 'backend') : ok()))
    const res = await run({ fetchFn: fn, ids: ['a', 'b'] })
    expect(res).toMatchObject({ outcome: 'completed', done: 1, failed: 1 })
    expect(calls.filter((c) => channelOf(c) === 'a')).toHaveLength(3)
    const a = (await getQueue()).find((r) => r.channelId === 'a') as UnsubQueueItem
    expect(a.status).toBe('failed')
    expect(a.error).toMatch(/3번 시도/)
    expect(await statusOf()).toEqual({ a: 'failed', b: 'done' })
  })

  it('the quota stops immediately, leaves the rest pending, and resumes next run', async () => {
    await prepareQueue(['a', 'b', 'c'])
    const first = mockFetch((_, n) => (n === 2 ? apiError(503, 'quota') : ok()))
    const res = await run({ fetchFn: first.fn, ids: ['a', 'b', 'c'] })
    expect(res).toMatchObject({ outcome: 'quota', done: 1, remaining: 2 })
    expect(res.message).toBe(
      '오늘 구독 취소할 수 있는 양을 다 써서 2개가 남았어요. 한국 시간 오후 5시쯤 다시 채워지면 이어서 해 주세요.',
    )
    expect(first.calls).toHaveLength(2) // no retry on quota
    expect(await statusOf()).toEqual({ a: 'done', b: 'pending', c: 'pending' })

    // Next day: prepare again (idempotent) and run the pending rows.
    await prepareQueue(['a', 'b', 'c'])
    const ids = orderedIds(await getQueue(), ['a', 'b', 'c'])
    expect(ids).toEqual(['b', 'c'])
    const second = mockFetch(() => ok())
    const res2 = await run({ fetchFn: second.fn, ids })
    expect(res2).toMatchObject({ outcome: 'completed', done: 2 })
    expect(second.calls.map(channelOf)).toEqual(['b', 'c'])
    expect(await statusOf()).toEqual({ a: 'done', b: 'done', c: 'done' })
  })

  it("the account's daily share stops the run with its own outcome", async () => {
    await prepareQueue(['a', 'b'])
    const { fn, calls } = mockFetch(() => apiError(429, 'account_limit'))
    const res = await run({ fetchFn: fn, ids: ['a', 'b'] })
    expect(res).toMatchObject({ outcome: 'limit', done: 0, remaining: 2 })
    expect(res.message).toMatch(/이 계정으로 오늘/)
    expect(calls).toHaveLength(1)
    expect(await statusOf()).toEqual({ a: 'pending', b: 'pending' })
  })

  it('a lost sign-in stops the run and keeps rows pending', async () => {
    await prepareQueue(['a', 'b'])
    const { fn, calls } = mockFetch(() => apiError(401, 'auth'))
    const res = await run({ fetchFn: fn, ids: ['a', 'b'] })
    expect(res).toMatchObject({ outcome: 'auth', done: 0, remaining: 2 })
    expect(calls).toHaveLength(1)
    expect(await statusOf()).toEqual({ a: 'pending', b: 'pending' })
  })

  it('abort stops after the current request', async () => {
    await prepareQueue(['a', 'b', 'c'])
    const ctl = new AbortController()
    const { fn, calls } = mockFetch(() => {
      ctl.abort() // user presses 중단 while the first request is in flight
      return ok()
    })
    const res = await run({ fetchFn: fn, ids: ['a', 'b', 'c'], signal: ctl.signal })
    expect(res).toMatchObject({ outcome: 'aborted', done: 1, remaining: 2 })
    expect(calls).toHaveLength(1)
    expect(await statusOf()).toEqual({ a: 'done', b: 'pending', c: 'pending' })
  })

  it('a failed row is retried after resetFailed', async () => {
    await prepareQueue(['a'])
    await run({ fetchFn: mockFetch(() => apiError(403, 'forbidden', 'x')).fn, ids: ['a'] })
    expect(await statusOf()).toEqual({ a: 'failed' })
    await resetFailed(['a'])
    await run({ fetchFn: mockFetch(() => ok()).fn, ids: ['a'] })
    expect(await statusOf()).toEqual({ a: 'done' })
  })
})

describe('DeckState with unsubscribed channels', () => {
  const ids = ['a', 'b', 'c', 'd']
  const setup = async () => {
    await saveImport(ids.map(ch), [], meta(4))
    const deck = await DeckState.load()
    if (!deck) throw new Error('no deck')
    return deck
  }

  it('refuses setDecision and skips undo for done channels (persisted across load)', async () => {
    const deck = await setup()
    await deck.decide('unsub') // a
    await deck.decide('keep') // b
    await deck.decide('unsub') // c
    await prepareQueue(['a', 'c'])
    await runQueue({
      subscribed: new Set(['c']),
      ids: ['c'],
      fetchFn: () => Promise.resolve(ok()),
    })
    const reloaded = await DeckState.load()
    if (!reloaded) throw new Error('no deck')
    expect(reloaded.isUnsubscribed('c')).toBe(true)
    expect(reloaded.isUnsubscribed('a')).toBe(false)

    await reloaded.setDecision('c', null)
    await reloaded.setDecision('c', 'keep')
    expect(reloaded.decisionOf('c')?.decision).toBe('unsub')
    expect((await getDecisions()).get('c')?.decision).toBe('unsub')

    // Undo: the entry for c is discarded; b's decision is undone instead.
    expect((await reloaded.undo())?.channelId).toBe('b')
    expect(reloaded.decisionOf('c')?.decision).toBe('unsub')
    expect(reloaded.decisionOf('b')).toBeUndefined()
    expect((await reloaded.undo())?.channelId).toBe('a')
    expect(reloaded.canUndo).toBe(false)
    expect(await historySize()).toBe(0)
  })

  it('markUnsubscribed locks a channel live; importDecisions keeps its unsub', async () => {
    const deck = await setup()
    await deck.decide('unsub') // a
    deck.markUnsubscribed('a')
    expect(deck.isUnsubscribed('a')).toBe(true)
    expect(await deck.undo()).toBeNull()
    expect(deck.decisionOf('a')?.decision).toBe('unsub')

    const res = await deck.importDecisions(
      [
        { channelId: 'a', decision: 'keep', at: 5 },
        { channelId: 'b', decision: 'keep', at: 5 },
      ],
      'replace',
    )
    expect(res).toEqual({ applied: 1, ignored: 1 })
    expect(deck.decisionOf('a')?.decision).toBe('unsub')
    const persisted = await getDecisions()
    expect(persisted.get('a')?.decision).toBe('unsub')
    expect(persisted.get('b')?.decision).toBe('keep')
  })
})

describe('quotaDay', () => {
  it('rolls over at midnight Pacific time, not local midnight', () => {
    // 2026-12-13 07:59 UTC = 12-12 23:59 PST; 08:00 UTC = 12-13 00:00 PST.
    expect(quotaDay(Date.UTC(2026, 11, 13, 7, 59))).toBe('2026-12-12')
    expect(quotaDay(Date.UTC(2026, 11, 13, 8, 0))).toBe('2026-12-13')
    // Summer: PDT is UTC-7.
    expect(quotaDay(Date.UTC(2026, 6, 1, 6, 59))).toBe('2026-06-30')
    expect(quotaDay(Date.UTC(2026, 6, 1, 7, 0))).toBe('2026-07-01')
  })
})
