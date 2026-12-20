import { describe, expect, it } from 'vitest'
import { BUILD, buildLabel, checkForUpdate, parseBuildInfo } from '../src/lib/app-update'
import type { BuildInfo } from '../src/lib/app-update'
import { buildInfo } from '../build/version'

const cur: BuildInfo = { id: 'abc1234-x1', commit: 'abc1234', builtAt: 1_000 }
const reply = (body: unknown, ok = true) =>
  (async () => ({ ok, json: async () => body })) as unknown as typeof fetch

describe('parseBuildInfo', () => {
  it('accepts a well-formed record and drops extra fields', () => {
    expect(parseBuildInfo({ ...cur, extra: 1 })).toEqual(cur)
  })
  it('rejects anything else', () => {
    for (const x of [
      null,
      'x',
      1,
      {},
      { ...cur, id: '' },
      { ...cur, builtAt: '1' },
      { ...cur, commit: 5 },
    ])
      expect(parseBuildInfo(x)).toBeNull()
  })
})

describe('checkForUpdate', () => {
  it('current when the server holds the same build', async () => {
    expect(await checkForUpdate(reply(cur), cur)).toEqual({ kind: 'current' })
  })
  it('available when the id differs', async () => {
    const latest = { ...cur, id: 'def5678-x2', commit: 'def5678', builtAt: 2_000 }
    expect(await checkForUpdate(reply(latest), cur)).toEqual({ kind: 'available', latest })
  })
  it('unknown on HTTP errors, bad bodies and network failures', async () => {
    expect(await checkForUpdate(reply(cur, false), cur)).toEqual({ kind: 'unknown' })
    expect(await checkForUpdate(reply({ nope: 1 }), cur)).toEqual({ kind: 'unknown' })
    const down = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    expect(await checkForUpdate(down, cur)).toEqual({ kind: 'unknown' })
    const html = (async () => ({
      ok: true,
      json: async () => {
        throw new SyntaxError('Unexpected token <')
      },
    })) as unknown as typeof fetch
    expect(await checkForUpdate(html, cur)).toEqual({ kind: 'unknown' })
  })
  it('asks without caches', async () => {
    let seen: RequestInit | undefined
    const spy = (async (_u: string, init?: RequestInit) => {
      seen = init
      return { ok: true, json: async () => cur }
    }) as unknown as typeof fetch
    await checkForUpdate(spy, cur)
    expect(seen?.cache).toBe('no-store')
  })
})

describe('build identity', () => {
  it('is compiled in', () => {
    expect(parseBuildInfo(BUILD)).toEqual(BUILD)
  })
  it('labels as hash and local time', () => {
    const t = new Date(2026, 11, 12, 9, 5).getTime()
    expect(buildLabel({ id: 'i', commit: 'abc1234+', builtAt: t })).toBe(
      'abc1234+ · 2026-12-12 09:05',
    )
  })
  it('takes the commit from SUBSIFT_COMMIT when given (Docker builds have no .git)', () => {
    const info = buildInfo(36, { SUBSIFT_COMMIT: '0123456789abcdef' })
    expect(info).toEqual({ id: '0123456-10', commit: '0123456', builtAt: 36 })
    expect(buildInfo(36, { SUBSIFT_COMMIT: 'not-a-sha' }).commit).not.toBe('not-a-s')
  })
})
