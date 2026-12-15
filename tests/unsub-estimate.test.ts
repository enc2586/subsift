import { describe, expect, it } from 'vitest'
import { getQuota, reportQuota } from '../src/lib/cloud'
import {
  channelsPossible,
  createQuotaReporter,
  etaSeconds,
  etaView,
  setupUnits,
} from '../src/lib/unsub-estimate'
import { nextQuotaReset, quotaDay } from '../src/lib/unsub-queue'

describe('channelsPossible', () => {
  it('leaves room for the list pages and the account check', () => {
    expect(setupUnits(0)).toBe(2)
    expect(setupUnits(120)).toBe(4)
    expect(channelsPossible(10_000, 120)).toBe(199) // (10000 - 4) / 50
    expect(channelsPossible(53, 10)).toBe(1)
    expect(channelsPossible(51, 10)).toBe(0)
    expect(channelsPossible(0, 10)).toBe(0)
  })
})

describe('etaSeconds', () => {
  it('waits for two finished channels, then uses the recent pace', () => {
    expect(etaSeconds(0, [], 10, 0)).toBeNull()
    expect(etaSeconds(0, [1000], 10, 1000)).toBeNull()
    // 1 s per channel, 8 left
    expect(etaSeconds(0, [1000, 2000], 10, 2000)).toBe(8)
    // counts down while the current channel is under way, never below zero
    expect(etaSeconds(0, [1000, 2000], 10, 2500)).toBe(7.5)
    expect(etaSeconds(0, [1000, 2000], 3, 9000)).toBe(0)
    expect(etaSeconds(0, [1000, 2000], 2, 2000)).toBe(0)
  })

  it('forgets a slow start after ten channels', () => {
    // first channel took 30 s, the next ten 1 s each
    const done = [30_000, ...Array.from({ length: 10 }, (_, i) => 31_000 + i * 1000)]
    expect(etaSeconds(0, done, 21, done[done.length - 1])).toBe(10)
  })
})

describe('etaView', () => {
  it('says soon, then 10-second steps, then whole minutes', () => {
    expect(etaView(4)).toEqual({ kind: 'soon' })
    expect(etaView(31)).toEqual({ kind: 'seconds', n: 40 })
    expect(etaView(59)).toEqual({ kind: 'seconds', n: 60 })
    expect(etaView(61)).toEqual({ kind: 'time', sec: 120 })
  })
})

describe('createQuotaReporter', () => {
  it('sends in batches and on flush, with the exhaustion flag', () => {
    const sent: [number, boolean][] = []
    const r = createQuotaReporter((u, e) => sent.push([u, e]), 100)
    r.add(3)
    r.add(50)
    expect(sent).toEqual([])
    r.add(50)
    expect(sent).toEqual([[103, false]])
    r.flush()
    expect(sent).toHaveLength(1) // nothing pending
    r.add(50)
    r.flush(true)
    r.flush(true)
    expect(sent).toEqual([
      [103, false],
      [50, true],
      [0, true],
    ])
  })
})

describe('getQuota / reportQuota', () => {
  it('reads the estimate and posts counts only', async () => {
    const calls: { url: string; init?: RequestInit }[] = []
    const fetchFn = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return Response.json({ version: 1, unitsLeft: 900, dailyUnits: 10_000 })
    }) as typeof fetch
    expect(await getQuota(fetchFn)).toEqual({ version: 1, unitsLeft: 900, dailyUnits: 10_000 })
    await reportQuota({ units: 52, exhausted: false }, fetchFn)
    expect(calls[1].url).toBe('api/v1/quota')
    expect(calls[1].init?.method).toBe('POST')
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ units: 52, exhausted: false })
  })

  it('is null without a server that knows the endpoint', async () => {
    const notFound = (async () => new Response('nope', { status: 404 })) as typeof fetch
    const broken = (async () => {
      throw new TypeError('offline')
    }) as typeof fetch
    const odd = (async () => Response.json({ version: 1 })) as typeof fetch
    for (const f of [notFound, broken, odd]) expect(await getQuota(f)).toBeNull()
  })
})

describe('nextQuotaReset', () => {
  it('is the next midnight Pacific time, in winter and summer', () => {
    const winter = Date.parse('2026-12-15T12:00:00Z') // 04:00 PST
    expect(new Date(nextQuotaReset(winter)).toISOString()).toBe('2026-12-16T08:00:00.000Z')
    const summer = Date.parse('2026-06-15T19:00:00Z') // 12:00 PDT
    expect(new Date(nextQuotaReset(summer)).toISOString()).toBe('2026-06-16T07:00:00.000Z')
    expect(quotaDay(nextQuotaReset(winter))).not.toBe(quotaDay(winter))
  })
})
