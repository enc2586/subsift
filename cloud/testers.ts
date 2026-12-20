// Test-user requests (OAUTH_TESTING): while Google sign-in is in "Testing", only accounts added as
// test users in Google Cloud get in. The app sends the Google account email here; the server
// queues it in SQLite, the registrar (cloud/registrar.ts) adds it in Google Cloud Console, and the
// app follows along with a ticket. Emails are never logged and never sent anywhere but Google.
//
// A request carries the passcode the operator handed out (TESTER_PASSCODE). Each wrong one locks
// the client out for twice as long as the last (PASSCODE_LOCK_MS, doubling up to a day); a right
// one clears the count.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Context, Hono } from 'hono'
import {
  CLOUD_API_VERSION,
  CLOUD_PATHS,
  MAX_PASSCODE_LENGTH,
  TICKET_RE,
  normalizeEmail,
} from '../src/lib/cloud-api.ts'
import type { TesterResponse, TesterState } from '../src/lib/cloud-api.ts'
import { pacificDay } from './channel-cache.ts'
import type { Notify } from './discord.ts'
import type { Store, TesterRow } from './store.ts'

/** Requests waiting for the registrar at once; more answer 'full' until it catches up. */
export const MAX_PENDING = 20
/** New requests one client may make per Pacific day. */
export const REQUESTS_PER_DAY = 5
/** Tickets older than this answer 'unknown'. */
export const TICKET_TTL_MS = 7 * 86_400_000
/** Lockout after the first wrong passcode; each next one doubles it, up to PASSCODE_LOCK_MAX_MS. */
export const PASSCODE_LOCK_MS = 5000
export const PASSCODE_LOCK_MAX_MS = 86_400_000
/** A client's wrong-passcode count is forgotten this long after its lockout ends. */
const PASSCODE_FORGET_MS = 86_400_000
/** Above this many tracked clients, forgotten ones are pruned. */
const PRUNE_AT = 10_000

/** The lockout after `fails` wrong passcodes in a row. */
export const passcodeLockMs = (fails: number) =>
  Math.min(PASSCODE_LOCK_MAX_MS, PASSCODE_LOCK_MS * 2 ** Math.min(fails - 1, 30))

/** Fake mode (YT_FAKE=1): a request counts as added this long after it was made. */
export const FAKE_ADD_MS = 3000

type Middleware = (c: Context, next: () => Promise<void>) => Promise<Response | void>

export interface TesterDeps {
  store: Store
  /** TESTER_LIMIT. */
  limit: number
  /** TESTER_PASSCODE; not empty. */
  passcode: string
  fake: boolean
  now: () => number
  notify: Notify
  /** Opaque key of the calling client. */
  client: (c: Context) => string
  /** Takes a request token for a client: 0, or seconds to wait. */
  throttle: (client: string) => number
  sameOrigin: Middleware
  bodyLimit: Middleware
}

export const ticketHash = (ticket: string) =>
  createHash('sha256').update(ticket).digest('base64url')

async function readField(c: Context, name: string): Promise<unknown> {
  try {
    const body = (await c.req.json()) as Record<string, unknown> | null
    return body?.[name]
  } catch {
    return undefined
  }
}

export function mountTesters<E extends object>(app: Hono<E>, deps: TesterDeps): void {
  const { store, now, notify } = deps
  // New requests per client today; memory only, like the other client limits.
  const requests = new Map<string, number>()
  let day = ''
  // Wrong passcodes per client, memory only: how many in a row and until when it is locked out.
  const fails = new Map<string, { n: number; until: number }>()
  const digest = (v: string) => createHash('sha256').update(v).digest()
  const passcode = digest(deps.passcode)
  const passcodeOk = (v: unknown) =>
    typeof v === 'string' &&
    v.length <= MAX_PASSCODE_LENGTH &&
    timingSafeEqual(digest(v.trim()), passcode)

  const answer = (c: Context, status: TesterState, ticket?: string) =>
    c.json({ version: CLOUD_API_VERSION, status, ...(ticket ? { ticket } : {}) } as TesterResponse)

  /** Fake mode stands in for the registrar: added after a moment, unless the name says fail. */
  const fakeAdvance = (row: TesterRow): TesterRow => {
    if (!deps.fake || row.status !== 'pending' || now() - row.requestedAt < FAKE_ADD_MS) return row
    const status = row.email.startsWith('fail') ? 'failed' : 'added'
    store.setTester(row.email, status, now(), 1)
    return { ...row, status }
  }

  /** The shared checks: origin, body size, request rate. */
  const guard: Middleware = async (c, next) => {
    const wait = deps.throttle(deps.client(c))
    if (wait) {
      c.header('Retry-After', String(wait))
      return c.json({ error: 'rate_limited' }, 429)
    }
    return next()
  }

  app.post(`/${CLOUD_PATHS.testers}`, deps.sameOrigin, deps.bodyLimit, guard, async (c) => {
    const client = deps.client(c)
    const t = now()
    const fail = fails.get(client)
    if (fail && t < fail.until) {
      // Locked out: the passcode is not even looked at.
      c.header('Retry-After', String(Math.ceil((fail.until - t) / 1000)))
      return c.json({ error: 'locked' }, 429)
    }
    let body: Record<string, unknown> | null = null
    try {
      body = (await c.req.json()) as Record<string, unknown> | null
    } catch {
      // not JSON: a wrong passcode like any other
    }
    if (!passcodeOk(body?.passcode)) {
      if (fails.size >= PRUNE_AT) {
        for (const [k, f] of fails) if (t - f.until >= PASSCODE_FORGET_MS) fails.delete(k)
      }
      const n = fail && t - fail.until < PASSCODE_FORGET_MS ? fail.n + 1 : 1
      const lock = passcodeLockMs(n)
      fails.set(client, { n, until: t + lock })
      c.header('Retry-After', String(Math.ceil(lock / 1000)))
      return c.json({ error: 'bad_passcode' }, 403)
    }
    fails.delete(client)

    const email = normalizeEmail(body?.email)
    if (!email) return c.json({ error: 'bad_request' }, 400)

    let row = store.tester(email)
    if (!row || row.status === 'failed') {
      const today = pacificDay(now())
      if (today !== day) {
        day = today
        requests.clear()
      }
      const made = requests.get(client) ?? 0
      if (made >= REQUESTS_PER_DAY) {
        c.header('Retry-After', '3600')
        return c.json({ error: 'rate_limited' }, 429)
      }
      const counts = store.testerCounts()
      const total = counts.pending + counts.added + counts.failed
      if (counts.pending >= MAX_PENDING || (!row && total >= deps.limit)) return answer(c, 'full')
      requests.set(client, made + 1)
      row = store.queueTester(email, now())
      notify(`테스트 사용자 등록 요청이 들어왔어요 (대기 ${counts.pending + 1}건)`)
    }

    const ticket = randomBytes(32).toString('base64url')
    store.addTesterTicket(ticketHash(ticket), email, now())
    return answer(c, row.status, ticket)
  })

  app.post(`/${CLOUD_PATHS.testerStatus}`, deps.sameOrigin, deps.bodyLimit, guard, async (c) => {
    const ticket = await readField(c, 'ticket')
    if (typeof ticket !== 'string' || !TICKET_RE.test(ticket)) {
      return c.json({ error: 'bad_request' }, 400)
    }
    const row = store.testerByTicket(ticketHash(ticket))
    return answer(c, row ? fakeAdvance(row).status : 'unknown')
  })
}
