import { describe, expect, it } from 'vitest'
import {
  readSent,
  readTester,
  requestTester,
  SENT_KEY,
  TESTER_KEY,
  writeSent,
  writeTester,
} from '../src/lib/tester'

function memory(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  }
}

describe('tester flag', () => {
  it('remembers and forgets registration', () => {
    const s = memory()
    expect(readTester(s)).toBe(false)
    writeTester(s, true)
    expect(s.getItem(TESTER_KEY)).toBe('1')
    expect(readTester(s)).toBe(true)
    writeTester(s, false)
    expect(readTester(s)).toBe(false)
  })

  it('survives storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readTester(broken)).toBe(false)
    expect(() => writeTester(broken, true)).not.toThrow()
  })
})

function server(status: number, body: unknown) {
  const calls: { url: string; body: unknown }[] = []
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) })
    return Response.json(body, { status })
  }) as unknown as typeof fetch
  return { calls, fetchFn }
}

describe('sent flag', () => {
  it('remembers that a request went out, not the email', () => {
    const s = memory()
    expect(readSent(s)).toBe(false)
    writeSent(s, true)
    expect(s.getItem(SENT_KEY)).toBe('1')
    expect(s.length).toBe(1)
    writeSent(s, false)
    expect(readSent(s)).toBe(false)
  })
})

describe('tester requests', () => {
  it('sends the email and the trimmed passcode', async () => {
    const s = server(200, { version: 1, status: 'sent' })
    expect(await requestTester('friend@example.com', ' code ', s.fetchFn)).toEqual({
      status: 'sent',
    })
    expect(s.calls).toEqual([
      { url: 'api/v1/testers', body: { email: 'friend@example.com', passcode: 'code' } },
    ])
  })

  it('turns refusals and odd answers into reasons', async () => {
    const reply = async (status: number, body: unknown) =>
      (await requestTester('friend@example.com', 'code', server(status, body).fetchFn)).status
    expect(await reply(400, { error: 'bad_request' })).toBe('invalid')
    expect(await reply(429, { error: 'rate_limited' })).toBe('rate_limited')
    expect(await reply(429, { error: 'locked' })).toBe('locked')
    expect(await reply(403, { error: 'bad_passcode' })).toBe('bad_passcode')
    expect(await reply(403, { error: 'forbidden_origin' })).toBe('unavailable')
    expect(await reply(404, { error: 'not_found' })).toBe('unavailable')
    expect(await reply(503, { error: 'unavailable' })).toBe('unavailable')
    expect(await reply(200, { version: 1, status: 'pending' })).toBe('unavailable')
    expect(await reply(200, { version: 2, status: 'sent' })).toBe('unavailable')
    const down = (async () => {
      throw new TypeError('offline')
    }) as unknown as typeof fetch
    expect((await requestTester('friend@example.com', 'code', down)).status).toBe('unavailable')
  })

  it('reads how long a lockout lasts', async () => {
    const fetchFn = (async () =>
      Response.json(
        { error: 'bad_passcode' },
        { status: 403, headers: { 'retry-after': '40' } },
      )) as unknown as typeof fetch
    expect(await requestTester('friend@example.com', 'guess', fetchFn)).toEqual({
      status: 'bad_passcode',
      retryAfter: 40,
    })
  })
})
