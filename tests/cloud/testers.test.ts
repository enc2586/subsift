import { describe, expect, it } from 'vitest'
import type { TesterResponse } from '../../src/lib/cloud-api.ts'
import { normalizeEmail } from '../../src/lib/cloud-api.ts'
import {
  FAKE_ADD_MS,
  MAX_PENDING,
  PASSCODE_LOCK_MAX_MS,
  PASSCODE_LOCK_MS,
  REQUESTS_PER_DAY,
  passcodeLockMs,
} from '../../cloud/testers.ts'
import { setup } from './helpers.ts'
import type { Setup } from './helpers.ts'

const CODE = 'test-passcode'
const ON = {
  OAUTH_CLIENT_ID: 'test-client',
  OAUTH_CLIENT_SECRET: 'test-secret',
  OAUTH_TESTING: '1',
  TESTER_PASSCODE: CODE,
}

function call(s: Setup, path: 'testers' | 'testers/status', body: unknown, origin?: string) {
  return s.app.request(`/api/v1/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
    body: JSON.stringify(body),
  })
}

async function ask(s: Setup, email: string, passcode = CODE) {
  const res = await call(s, 'testers', { email, passcode })
  return { res, body: (await res.json()) as TesterResponse }
}

async function status(s: Setup, ticket: string) {
  const res = await call(s, 'testers/status', { ticket })
  return ((await res.json()) as TesterResponse).status
}

describe('normalizeEmail', () => {
  it('trims and lower-cases plausible addresses and refuses the rest', () => {
    expect(normalizeEmail('  Friend.Name@Example.com ')).toBe('friend.name@example.com')
    for (const bad of ['', 'friend', 'a@b', 'a b@example.com', 'a@@example.com', 'a@.com', 7]) {
      expect(normalizeEmail(bad)).toBeNull()
    }
    expect(normalizeEmail(`${'a'.repeat(250)}@x.co`)).toBeNull()
  })
})

describe('test-user requests', () => {
  it('exist only with OAUTH_TESTING=1 and bulk unsubscribe set up', async () => {
    const noCode: Record<string, string> = { ...ON, TESTER_PASSCODE: '' }
    for (const env of [{ OAUTH_TESTING: '1' }, { ...ON, OAUTH_TESTING: '0' }, noCode]) {
      const res = await call(setup(env), 'testers', { email: 'friend@example.com', passcode: CODE })
      expect(res.status).toBe(404)
    }
  })

  it('queues an email once, answers with a ticket, and tells the operator without the email', async () => {
    const s = setup(ON)
    const a = await ask(s, 'Friend@Example.com')
    expect(a.res.status).toBe(200)
    expect(a.body).toMatchObject({ version: 1, status: 'pending' })
    expect(a.body.ticket).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(s.store.tester('friend@example.com')?.status).toBe('pending')
    expect(s.notices).toEqual(['테스트 사용자 등록 요청이 들어왔어요 (대기 1건)'])

    const b = await ask(s, 'friend@example.com')
    expect(b.body.status).toBe('pending')
    expect(b.body.ticket).not.toBe(a.body.ticket)
    expect(s.notices).toHaveLength(1)
    expect(s.store.testers()).toHaveLength(1)

    // Nothing personal in the logs or the notices.
    expect([...s.logs, ...s.notices].join('\n')).not.toMatch(/friend|example/i)
    expect(s.logs.at(-1)).toMatch(/^POST \/api\/v1\/testers 200/)
  })

  it('follows a ticket to the registrar’s result', async () => {
    const s = setup(ON)
    const { body } = await ask(s, 'friend@example.com')
    expect(await status(s, body.ticket!)).toBe('pending')
    s.store.setTester('friend@example.com', 'added', s.clock.now, 1)
    expect(await status(s, body.ticket!)).toBe('added')
    // An added account asking again is told so at once.
    expect((await ask(s, 'friend@example.com')).body.status).toBe('added')
    s.store.removeTester('friend@example.com')
    expect(await status(s, body.ticket!)).toBe('unknown')
    expect(await status(s, 'x'.repeat(43))).toBe('unknown')
  })

  it('puts a failed request back in the queue when asked again', async () => {
    const s = setup(ON)
    await ask(s, 'friend@example.com')
    s.store.setTester('friend@example.com', 'failed', s.clock.now, 3)
    expect((await ask(s, 'friend@example.com')).body.status).toBe('pending')
    expect(s.store.tester('friend@example.com')).toMatchObject({ status: 'pending', attempts: 0 })
    expect(s.notices).toHaveLength(2)
  })

  it('refuses bad input', async () => {
    const s = setup(ON)
    expect((await call(s, 'testers', { email: 'not an email', passcode: CODE })).status).toBe(400)
    expect((await call(s, 'testers', { passcode: CODE })).status).toBe(400)
    expect((await call(s, 'testers/status', { ticket: 'short' })).status).toBe(400)
    expect(
      (await call(s, 'testers', { email: 'a@example.com', passcode: CODE }, 'https://evil.example'))
        .status,
    ).toBe(403)
    expect(s.store.testers()).toEqual([])
  })

  it('answers full at TESTER_LIMIT and when the queue is long, without queueing', async () => {
    const s = setup({ ...ON, TESTER_LIMIT: '2' })
    s.store.queueTester('one@example.com', s.clock.now)
    s.store.queueTester('two@example.com', s.clock.now)
    s.store.setTester('two@example.com', 'added', s.clock.now, 1)
    const full = await ask(s, 'three@example.com')
    expect(full.body).toEqual({ version: 1, status: 'full' })
    expect(s.store.tester('three@example.com')).toBeUndefined()
    // Someone already on the list still gets an answer.
    expect((await ask(s, 'two@example.com')).body.status).toBe('added')

    const q = setup(ON)
    for (let i = 0; i < MAX_PENDING; i++) q.store.queueTester(`p${i}@example.com`, q.clock.now)
    expect((await ask(q, 'late@example.com')).body.status).toBe('full')
  })

  it('caps new requests per client per day', async () => {
    const s = setup(ON)
    for (let i = 0; i < REQUESTS_PER_DAY; i++) {
      expect((await ask(s, `f${i}@example.com`)).res.status).toBe(200)
    }
    const over = await ask(s, 'more@example.com')
    expect(over.res.status).toBe(429)
    expect(over.res.headers.get('retry-after')).toBe('3600')
    // Asking about one already queued is not a new request.
    expect((await ask(s, 'f0@example.com')).res.status).toBe(200)
    s.peer.address = '203.0.113.9'
    expect((await ask(s, 'more@example.com')).res.status).toBe(200)
    s.clock.now += 86_400_000
    s.peer.address = '203.0.113.1'
    expect((await ask(s, 'next-day@example.com')).res.status).toBe(200)
  })

  it('locks a client out for longer after each wrong passcode', async () => {
    const s = setup(ON)
    const wrong = await ask(s, 'friend@example.com', 'guess')
    expect(wrong.res.status).toBe(403)
    expect(wrong.body).toEqual({ error: 'bad_passcode' })
    expect(wrong.res.headers.get('retry-after')).toBe(String(PASSCODE_LOCK_MS / 1000))
    expect(s.store.testers()).toEqual([])

    // Locked: even the right passcode waits.
    s.clock.now += PASSCODE_LOCK_MS - 1000
    const locked = await ask(s, 'friend@example.com')
    expect(locked.res.status).toBe(429)
    expect(locked.body).toEqual({ error: 'locked' })
    expect(locked.res.headers.get('retry-after')).toBe('1')

    // The next wrong one doubles the wait.
    s.clock.now += 1000
    expect((await ask(s, 'friend@example.com', 'guess2')).res.headers.get('retry-after')).toBe(
      String((2 * PASSCODE_LOCK_MS) / 1000),
    )
    s.clock.now += 2 * PASSCODE_LOCK_MS
    expect((await ask(s, 'friend@example.com', '')).res.headers.get('retry-after')).toBe(
      String((4 * PASSCODE_LOCK_MS) / 1000),
    )
    // Another client is not affected.
    s.peer.address = '203.0.113.9'
    expect((await ask(s, 'other@example.com')).res.status).toBe(200)

    // The right passcode after the lockout clears the count.
    s.peer.address = '203.0.113.1'
    s.clock.now += 4 * PASSCODE_LOCK_MS
    expect((await ask(s, 'friend@example.com')).body.status).toBe('pending')
    expect((await ask(s, 'friend@example.com', 'guess')).res.headers.get('retry-after')).toBe(
      String(PASSCODE_LOCK_MS / 1000),
    )
    // Nothing of the passcode in the logs.
    expect(s.logs.join('\n')).not.toMatch(/guess|passcode/)
  })

  it('doubles the lockout up to a day', () => {
    expect([1, 2, 3, 4].map(passcodeLockMs)).toEqual([5000, 10_000, 20_000, 40_000])
    expect(passcodeLockMs(20)).toBe(PASSCODE_LOCK_MAX_MS)
    expect(passcodeLockMs(1000)).toBe(PASSCODE_LOCK_MAX_MS)
  })

  it('adds requests by itself in fake mode', async () => {
    const s = setup({ ...ON, YT_FAKE: '1' })
    const ok = (await ask(s, 'friend@example.com')).body.ticket!
    const bad = (await ask(s, 'fail@example.com')).body.ticket!
    expect(await status(s, ok)).toBe('pending')
    s.clock.now += FAKE_ADD_MS
    expect(await status(s, ok)).toBe('added')
    expect(await status(s, bad)).toBe('failed')
  })
})

describe('tester store', () => {
  it('drops old tickets and counts by status', () => {
    const s = setup(ON)
    s.store.queueTester('a@example.com', 1)
    s.store.queueTester('b@example.com', 2)
    s.store.setTester('b@example.com', 'added', 3, 1)
    s.store.addTesterTicket('old', 'a@example.com', 10)
    s.store.addTesterTicket('new', 'a@example.com', 20)
    s.store.purgeTesterTickets(15)
    expect(s.store.testerByTicket('old')).toBeUndefined()
    expect(s.store.testerByTicket('new')?.email).toBe('a@example.com')
    expect(s.store.testerCounts()).toEqual({ pending: 1, added: 1, failed: 0 })
    expect(s.store.testers('pending').map((r) => r.email)).toEqual(['a@example.com'])
    expect(s.store.removeTester('a@example.com')).toBe(true)
    expect(s.store.testerByTicket('new')).toBeUndefined()
    expect(s.store.removeTester('a@example.com')).toBe(false)
  })
})
