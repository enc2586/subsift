import { describe, expect, it } from 'vitest'
import type { TesterResponse } from '../../src/lib/cloud-api.ts'
import { normalizeEmail } from '../../src/lib/cloud-api.ts'
import { FAKE_ADD_MS, MAX_PENDING, REQUESTS_PER_DAY } from '../../cloud/testers.ts'
import { setup } from './helpers.ts'
import type { Setup } from './helpers.ts'

const ON = {
  OAUTH_CLIENT_ID: 'test-client',
  OAUTH_CLIENT_SECRET: 'test-secret',
  OAUTH_TESTING: '1',
}

function call(s: Setup, path: 'testers' | 'testers/status', body: unknown, origin?: string) {
  return s.app.request(`/api/v1/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
    body: JSON.stringify(body),
  })
}

async function ask(s: Setup, email: string) {
  const res = await call(s, 'testers', { email })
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
    for (const env of [{ OAUTH_TESTING: '1' }, { ...ON, OAUTH_TESTING: '0' }]) {
      const res = await call(setup(env), 'testers', { email: 'friend@example.com' })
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
    expect((await call(s, 'testers', { email: 'not an email' })).status).toBe(400)
    expect((await call(s, 'testers', {})).status).toBe(400)
    expect((await call(s, 'testers/status', { ticket: 'short' })).status).toBe(400)
    expect(
      (await call(s, 'testers', { email: 'a@example.com' }, 'https://evil.example')).status,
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
