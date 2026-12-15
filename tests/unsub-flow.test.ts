import { describe, expect, it } from 'vitest'
import { checkAccount, endingOf } from '../src/lib/unsub-flow'
import type { RunResult } from '../src/lib/unsub-queue'
import {
  captureSignInResult,
  getAccount,
  signInError,
  startSignIn,
  takeSignInReturn,
} from '../src/lib/auth'
import type { FetchFn } from '../src/lib/auth'

const subs = (...ids: string[]) => new Set(ids)
const range = (n: number, p = 'UC') => Array.from({ length: n }, (_, i) => `${p}${i}`)

describe('checkAccount', () => {
  it('matches the account the Takeout came from', () => {
    const takeout = range(20)
    const r = checkAccount(takeout, subs(...takeout), ['UC1', 'UC2'])
    expect(r).toMatchObject({ verdict: 'match', overlap: 20, targetsFound: 2, targets: 2 })
  })

  it('still matches after the targets were unsubscribed by hand since the export', () => {
    const takeout = range(20)
    const r = checkAccount(takeout, subs(...takeout.slice(5)), takeout.slice(0, 5))
    expect(r.verdict).toBe('match')
    expect(r.targetsFound).toBe(0)
  })

  it('flags another account with its own subscriptions', () => {
    const r = checkAccount(range(20), subs(...range(30, 'UX'), 'UC3'), ['UC1', 'UC2', 'UC3'])
    expect(r).toMatchObject({ verdict: 'mismatch', overlap: 1, targetsFound: 1 })
  })

  it('treats an account without subscriptions as empty', () => {
    expect(checkAccount(range(5), subs(), ['UC1']).verdict).toBe('empty')
  })

  it('falls back to the targets when the Takeout had no subscription list', () => {
    expect(checkAccount([], subs('UC1', 'UC9'), ['UC1']).verdict).toBe('match')
  })
})

const run = (r: Partial<RunResult>): RunResult => ({
  outcome: 'completed',
  done: 0,
  failed: 0,
  remaining: 0,
  message: '',
  ...r,
})

describe('endingOf', () => {
  it('celebrates only when nothing is left', () => {
    expect(endingOf(run({ done: 5 }))).toEqual({
      ending: 'success',
      done: 5,
      left: 0,
      reason: null,
    })
  })

  it('apologises for failures, quota and expired logins', () => {
    expect(endingOf(run({ done: 3, failed: 2 }))).toMatchObject({
      ending: 'sorry',
      left: 2,
      reason: 'errors',
    })
    expect(endingOf(run({ outcome: 'quota', done: 3, remaining: 4 }))).toMatchObject({
      ending: 'sorry',
      left: 4,
      reason: 'quota',
    })
    expect(endingOf(run({ outcome: 'limit', done: 1, remaining: 2 }))).toMatchObject({
      ending: 'sorry',
      left: 2,
      reason: 'limit',
    })
    expect(endingOf(run({ outcome: 'auth', remaining: 4 }))).toMatchObject({
      ending: 'sorry',
      done: 0,
      reason: 'auth',
    })
  })

  it('reports a stop as stopped, not as a failure', () => {
    expect(endingOf(run({ outcome: 'aborted', done: 1, remaining: 3 })).ending).toBe('stopped')
  })
})

/** A Storage in memory. */
function memoryStorage(): Storage {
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

function fakeLocation(url: string) {
  const u = new URL(url)
  let replaced = ''
  const loc = { search: u.search, pathname: u.pathname, hash: u.hash } as Location
  const hist = {
    state: null,
    replaceState: (_s: unknown, _t: string, to: string) => (replaced = to),
  }
  return { loc, hist: hist as unknown as History, replaced: () => replaced }
}

describe('sign-in round trip', () => {
  it('remembers the retry across the trip and drops ?signin= from the address', () => {
    const storage = memoryStorage()
    let went = ''
    startSignIn({ retry: true }, storage, (url) => (went = url))
    expect(went).toBe('api/v1/auth/start')

    const back = fakeLocation('https://app.example/?signin=ok&x=1#result')
    captureSignInResult(back.loc, back.hist)
    expect(back.replaced()).toBe('/?x=1#result')
    expect(takeSignInReturn(storage)).toEqual({ result: 'ok', intent: { retry: true } })
    // Consumed: a reload is not another return.
    expect(takeSignInReturn(storage)).toBeNull()
  })

  it('ignores a return without an intent, and an intent older than 15 minutes', () => {
    const storage = memoryStorage()
    const back = fakeLocation('https://app.example/?signin=ok#result')
    captureSignInResult(back.loc, back.hist)
    expect(takeSignInReturn(storage)).toBeNull()

    startSignIn({ retry: false }, storage, () => {})
    captureSignInResult(back.loc, back.hist)
    expect(takeSignInReturn(storage, Date.now() + 16 * 60_000)).toBeNull()
  })

  it('reads unknown results as failed and maps them to errors', () => {
    const storage = memoryStorage()
    startSignIn({ retry: false }, storage, () => {})
    const back = fakeLocation('https://app.example/?signin=%3Cx%3E#result')
    captureSignInResult(back.loc, back.hist)
    expect(takeSignInReturn(storage)?.result).toBe('failed')
    expect(signInError('ok')).toBeNull()
    expect(signInError('denied')?.reason).toBe('access_denied')
    expect(signInError('scope')?.reason).toBe('scope_missing')
    expect(signInError('failed')?.reason).toBe('failed')
  })

  it('getAccount reads the session and fails on anything that is not our server', async () => {
    const answer =
      (body: unknown, status = 200): FetchFn =>
      () =>
        Promise.resolve(new Response(JSON.stringify(body), { status }))
    expect(
      await getAccount(
        answer({
          version: 1,
          signedIn: true,
          perDay: 100,
          leftToday: 40,
          channel: { id: 'UCme', title: 'Test', thumbnailUrl: '' },
        }),
      ),
    ).toMatchObject({ signedIn: true, leftToday: 40, perDay: 100, channel: { id: 'UCme' } })
    expect(await getAccount(answer({ version: 1, signedIn: false, perDay: 100 }))).toEqual({
      version: 1,
      signedIn: false,
      perDay: 100,
    })
    await expect(getAccount(answer('<html>', 502))).rejects.toMatchObject({ reason: 'failed' })
  })
})
