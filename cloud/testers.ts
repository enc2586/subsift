// Test-user requests (OAUTH_TESTING): while Google sign-in is in "Testing", only accounts added as
// test users in Google Cloud get in. The app sends the Google account email here with the passcode
// the operator handed out (TESTER_PASSCODE); the server posts it to the operator's Discord channel
// with a prompt for adding it (cloud/tester-prompt.ts), and the operator adds it from the Mac and
// tells the person. The server keeps no email: not on disk, not in the log. In memory it keeps
// only a hash of each email it passed on lately, so a second tap does not post twice.
//
// Each wrong passcode locks the client out for twice as long as the last (PASSCODE_LOCK_MS,
// doubling up to a day); a right one clears the count.
import { createHash, timingSafeEqual } from 'node:crypto'
import type { Context, Hono } from 'hono'
import {
  CLOUD_API_VERSION,
  CLOUD_PATHS,
  MAX_PASSCODE_LENGTH,
  normalizeEmail,
} from '../src/lib/cloud-api.ts'
import type { TesterResponse } from '../src/lib/cloud-api.ts'
import { pacificDay } from './channel-cache.ts'
import type { Discord } from './discord.ts'
import { testerMessages } from './tester-prompt.ts'

/** Requests one client may pass on per Pacific day. */
export const REQUESTS_PER_DAY = 5
/** The same email again within this long is answered without posting it again. */
export const REPEAT_MS = 3600_000
/** Lockout after the first wrong passcode; each next one doubles it, up to PASSCODE_LOCK_MAX_MS. */
export const PASSCODE_LOCK_MS = 5000
export const PASSCODE_LOCK_MAX_MS = 86_400_000
/** A client's wrong-passcode count is forgotten this long after its lockout ends. */
const PASSCODE_FORGET_MS = 86_400_000
/** Above this many tracked clients or emails, forgotten ones are pruned. */
const PRUNE_AT = 10_000

/** The lockout after `fails` wrong passcodes in a row. */
export const passcodeLockMs = (fails: number) =>
  Math.min(PASSCODE_LOCK_MAX_MS, PASSCODE_LOCK_MS * 2 ** Math.min(fails - 1, 30))

type Middleware = (c: Context, next: () => Promise<void>) => Promise<Response | void>

export interface TesterDeps {
  /** TESTER_PASSCODE; not empty. */
  passcode: string
  /** GCP_PROJECT_ID for the prompt; may be empty. */
  projectId: string
  /** Where requests go. */
  discord: Discord
  now: () => number
  /** Opaque key of the calling client. */
  client: (c: Context) => string
  /** Takes a request token for a client: 0, or seconds to wait. */
  throttle: (client: string) => number
  sameOrigin: Middleware
  bodyLimit: Middleware
}

export function mountTesters<E extends object>(app: Hono<E>, deps: TesterDeps): void {
  const { now } = deps
  // Requests passed on per client today; memory only, like the other client limits.
  const requests = new Map<string, number>()
  let day = ''
  // Wrong passcodes per client, memory only: how many in a row and until when it is locked out.
  const fails = new Map<string, { n: number; until: number }>()
  // Emails passed on lately, by hash: when.
  const recent = new Map<string, number>()
  const digest = (v: string) => createHash('sha256').update(v).digest()
  const passcode = digest(deps.passcode)
  const passcodeOk = (v: unknown) =>
    typeof v === 'string' &&
    v.length <= MAX_PASSCODE_LENGTH &&
    timingSafeEqual(digest(v.trim()), passcode)

  const sent = (c: Context) =>
    c.json({ version: CLOUD_API_VERSION, status: 'sent' } satisfies TesterResponse)

  app.post(`/${CLOUD_PATHS.testers}`, deps.sameOrigin, deps.bodyLimit, async (c) => {
    const client = deps.client(c)
    const wait = deps.throttle(client)
    if (wait) {
      c.header('Retry-After', String(wait))
      return c.json({ error: 'rate_limited' }, 429)
    }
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

    const key = digest(email).toString('base64url')
    const last = recent.get(key)
    if (last !== undefined && t - last < REPEAT_MS) return sent(c)

    const today = pacificDay(t)
    if (today !== day) {
      day = today
      requests.clear()
    }
    const made = requests.get(client) ?? 0
    if (made >= REQUESTS_PER_DAY) {
      c.header('Retry-After', '3600')
      return c.json({ error: 'rate_limited' }, 429)
    }
    if (!(await deps.discord(testerMessages(email, deps.projectId, t)))) {
      return c.json({ error: 'unavailable' }, 503)
    }
    requests.set(client, made + 1)
    if (recent.size >= PRUNE_AT) {
      for (const [k, at] of recent) if (t - at >= REPEAT_MS) recent.delete(k)
    }
    recent.set(key, t)
    return sent(c)
  })
}
