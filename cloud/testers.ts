// Test-user requests (OAUTH_TESTING): while Google sign-in is in "Testing", only accounts added as
// test users in Google Cloud get in. The app sends the Google account email here; the server
// queues it in SQLite, the registrar (cloud/registrar.ts) adds it in Google Cloud Console, and the
// app follows along with a ticket. Emails are never logged and never sent anywhere but Google.
import { createHash, randomBytes } from 'node:crypto'
import type { Context, Hono } from 'hono'
import { CLOUD_API_VERSION, CLOUD_PATHS, TICKET_RE, normalizeEmail } from '../src/lib/cloud-api.ts'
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
/** Fake mode (YT_FAKE=1): a request counts as added this long after it was made. */
export const FAKE_ADD_MS = 3000

type Middleware = (c: Context, next: () => Promise<void>) => Promise<Response | void>

export interface TesterDeps {
  store: Store
  /** TESTER_LIMIT. */
  limit: number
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
    const email = normalizeEmail(await readField(c, 'email'))
    if (!email) return c.json({ error: 'bad_request' }, 400)

    let row = store.tester(email)
    if (!row || row.status === 'failed') {
      const client = deps.client(c)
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
