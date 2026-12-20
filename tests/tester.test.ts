import { describe, expect, it } from 'vitest'
import {
  readTester,
  readTicket,
  requestTester,
  TESTER_KEY,
  testerRequestHref,
  testerStatus,
  TICKET_KEY,
  writeTester,
  writeTicket,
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

describe('testerRequestHref', () => {
  const mail = { subject: 'Subsift 등록 요청', body: '등록해 주세요.\n\n이메일: ' }

  it('drafts a mail for a mailto: contact', () => {
    const href = testerRequestHref('mailto:op@example.com', mail)
    expect(href.startsWith('mailto:op@example.com?')).toBe(true)
    expect(href).not.toContain('+')
    const params = new URLSearchParams(href.split('?')[1])
    expect(params.get('subject')).toBe(mail.subject)
    expect(params.get('body')).toBe(mail.body)
  })

  it('keeps the contact’s own mailto parameters and replaces subject and body', () => {
    const href = testerRequestHref('mailto:op@example.com?cc=b@example.com&subject=old', mail)
    const params = new URLSearchParams(href.split('?')[1])
    expect(params.get('cc')).toBe('b@example.com')
    expect(params.get('subject')).toBe(mail.subject)
  })

  it('opens an https contact as is and drops anything else', () => {
    expect(testerRequestHref(' https://open.kakao.com/o/test ', mail)).toBe(
      'https://open.kakao.com/o/test',
    )
    expect(testerRequestHref('', mail)).toBe('')
    expect(testerRequestHref('javascript:alert(1)', mail)).toBe('')
    expect(testerRequestHref('http://example.com', mail)).toBe('')
  })
})

const TICKET = 'a'.repeat(43)

function server(status: number, body: unknown) {
  const calls: { url: string; body: unknown }[] = []
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) })
    return Response.json(body, { status })
  }) as unknown as typeof fetch
  return { calls, fetchFn }
}

describe('tester ticket', () => {
  it('keeps only well-formed tickets', () => {
    const s = memory()
    writeTicket(s, TICKET)
    expect(readTicket(s)).toBe(TICKET)
    s.setItem(TICKET_KEY, 'junk')
    expect(readTicket(s)).toBe('')
    writeTicket(s, '')
    expect(s.getItem(TICKET_KEY)).toBeNull()
  })
})

describe('tester requests', () => {
  it('sends the email and reads the ticket', async () => {
    const s = server(200, { version: 1, status: 'pending', ticket: TICKET })
    expect(await requestTester('friend@example.com', ' code ', s.fetchFn)).toEqual({
      status: 'pending',
      ticket: TICKET,
    })
    expect(s.calls).toEqual([
      { url: 'api/v1/testers', body: { email: 'friend@example.com', passcode: 'code' } },
    ])
  })

  it('asks about a ticket', async () => {
    const s = server(200, { version: 1, status: 'added' })
    expect(await testerStatus(TICKET, s.fetchFn)).toEqual({ status: 'added' })
    expect(s.calls[0]).toEqual({ url: 'api/v1/testers/status', body: { ticket: TICKET } })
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
    expect(await reply(200, { version: 1, status: 'maybe' })).toBe('unavailable')
    expect(await reply(200, { version: 2, status: 'added' })).toBe('unavailable')
    const down = (async () => {
      throw new TypeError('offline')
    }) as unknown as typeof fetch
    expect((await requestTester('friend@example.com', 'code', down)).status).toBe('unavailable')
    // A malformed ticket is dropped.
    const odd = server(200, { version: 1, status: 'pending', ticket: 'short' })
    expect(await requestTester('friend@example.com', 'code', odd.fetchFn)).toEqual({
      status: 'pending',
    })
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
