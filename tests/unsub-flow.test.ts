import { describe, expect, it } from 'vitest'
import { checkAccount, endingOf } from '../src/lib/unsub-flow'
import type { RunResult } from '../src/lib/unsub-queue'
import { getMyChannel } from '../src/lib/youtube-oauth'
import type { FetchFn } from '../src/lib/youtube-oauth'

const subs = (...ids: string[]) => new Map(ids.map((id) => [id, `sub-${id}`]))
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
  calls: 0,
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

describe('getMyChannel', () => {
  it('reads the title and thumbnail of the signed-in channel', async () => {
    let url = ''
    const fetchFn: FetchFn = (u) => {
      url = u
      return Promise.resolve(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'UCme',
                snippet: {
                  title: 'Test Channel',
                  thumbnails: { default: { url: 'https://yt3.ggpht.com/test=s88' } },
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    }
    const me = await getMyChannel('test-token', fetchFn)
    expect(url).toContain('mine=true')
    expect(me).toEqual({
      id: 'UCme',
      title: 'Test Channel',
      thumbnailUrl: 'https://yt3.ggpht.com/test=s88',
    })
  })

  it('is null for an account without a YouTube channel', async () => {
    const fetchFn: FetchFn = () => Promise.resolve(new Response('{"items":[]}', { status: 200 }))
    expect(await getMyChannel('test-token', fetchFn)).toBeNull()
  })
})
