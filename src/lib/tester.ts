/**
 * Test-user registration, for a server whose Google sign-in is in "Testing" (CloudConfig
 * oauthTesting). Google lets only the accounts added as test users through, so before the first
 * sign-in the app asks for the Google account email and sends it to the server
 * (api/v1/testers), which queues it; the server's registrar adds it in Google Cloud and the app
 * follows along with a ticket until it is in.
 *
 * Once an account is in (or someone says it already is), this device remembers it (localStorage)
 * and the step is skipped; coming back from Google without signing in forgets it, so the step
 * shows again. The email itself is kept nowhere on the device; the ticket is, so a closed step
 * picks up where it was.
 *
 * Storage and fetch come in as arguments so tests run in Node.
 */
import { CLOUD_API_VERSION, CLOUD_PATHS, TICKET_RE } from './cloud-api'
import type { TesterState } from './cloud-api'
import { cloudInit, cloudUrl } from './cloud-url'

export const TESTER_KEY = 'subsift-tester'
/** localStorage: the ticket of the request in progress. */
export const TICKET_KEY = 'subsift-tester-ticket'
/** How often the step asks how a request stands, and for how long. */
export const POLL_MS = 4000
export const POLL_FOR_MS = 5 * 60_000

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** True when this device was told its Google account is a registered test user. */
export function readTester(store: Store): boolean {
  try {
    return store.getItem(TESTER_KEY) === '1'
  } catch {
    return false
  }
}

export function writeTester(store: Store, on: boolean): void {
  try {
    if (on) store.setItem(TESTER_KEY, '1')
    else store.removeItem(TESTER_KEY)
  } catch {
    // Private mode: the step just shows again next time.
  }
}

export function readTicket(store: Store): string {
  try {
    const t = store.getItem(TICKET_KEY) ?? ''
    return TICKET_RE.test(t) ? t : ''
  } catch {
    return ''
  }
}

export function writeTicket(store: Store, ticket: string): void {
  try {
    if (ticket) store.setItem(TICKET_KEY, ticket)
    else store.removeItem(TICKET_KEY)
  } catch {
    // Private mode: the step asks for the email again next time.
  }
}

/**
 * What the server said: where the request stands (and its ticket), or why it could not answer:
 * - invalid: it refused the email
 * - bad_passcode: wrong passcode; locked out for `retryAfter` seconds
 * - locked: still locked out after wrong passcodes, for `retryAfter` seconds
 * - rate_limited: too many requests
 * - unavailable: no answer
 */
export interface TesterReply {
  status: TesterState | 'invalid' | 'bad_passcode' | 'locked' | 'rate_limited' | 'unavailable'
  ticket?: string
  retryAfter?: number
}

const STATES: TesterState[] = ['pending', 'added', 'failed', 'full', 'unknown']

async function call(path: string, body: object, fetchFn: typeof fetch): Promise<TesterReply> {
  let res: Response
  try {
    res = await fetchFn(
      cloudUrl(path),
      cloudInit({
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
      }),
    )
  } catch {
    return { status: 'unavailable' }
  }
  const ra = Number(res.headers.get('retry-after'))
  const retryAfter = Number.isFinite(ra) && ra > 0 ? ra : 0
  if (res.status === 400) return { status: 'invalid' }
  try {
    const j = (await res.json()) as Record<string, unknown> | null
    if (res.status === 403 && j?.error === 'bad_passcode')
      return { status: 'bad_passcode', retryAfter }
    if (res.status === 429) {
      return { status: j?.error === 'locked' ? 'locked' : 'rate_limited', retryAfter }
    }
    if (!res.ok || j?.version !== CLOUD_API_VERSION) return { status: 'unavailable' }
    const status = j.status as TesterState
    if (!STATES.includes(status)) return { status: 'unavailable' }
    const ticket = typeof j.ticket === 'string' && TICKET_RE.test(j.ticket) ? j.ticket : undefined
    return ticket ? { status, ticket } : { status }
  } catch {
    return { status: res.status === 429 ? 'rate_limited' : 'unavailable', retryAfter }
  }
}

/** Asks the server to register an email as a test user, with the operator's passcode. */
export function requestTester(
  email: string,
  passcode: string,
  fetchFn: typeof fetch = fetch,
): Promise<TesterReply> {
  return call(CLOUD_PATHS.testers, { email, passcode: passcode.trim() }, fetchFn)
}

/** Where the request behind a ticket stands. */
export function testerStatus(ticket: string, fetchFn: typeof fetch = fetch): Promise<TesterReply> {
  return call(CLOUD_PATHS.testerStatus, { ticket }, fetchFn)
}

/**
 * Where "tell the operator" goes when the automatic registration cannot help (failed, full): a
 * mailto: contact with the subject and body filled in, an
 * https: contact as is, nothing ('') for any other or missing contact.
 */
export function testerRequestHref(
  contact: string,
  mail: { subject: string; body: string },
): string {
  const c = contact.trim()
  if (/^mailto:/i.test(c)) {
    const [to, query = ''] = c.split('?', 2)
    const params = new URLSearchParams(query)
    params.set('subject', mail.subject)
    params.set('body', mail.body)
    // mailto: wants %20 for spaces (RFC 6068); URLSearchParams writes '+'.
    return `${to}?${params.toString().replace(/\+/g, '%20')}`
  }
  return /^https:\/\//i.test(c) ? c : ''
}
