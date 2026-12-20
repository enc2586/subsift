/**
 * Test-user registration, for a server whose Google sign-in is in "Testing" (CloudConfig
 * oauthTesting). Google lets only the accounts added as test users through, so before the first
 * sign-in the app asks for the Google account email and the operator's passcode and sends them to
 * the server (api/v1/testers), which passes the email to the operator. The operator adds it in
 * Google Cloud by hand and tells the person, who then signs in.
 *
 * This device remembers two things (localStorage), never the email: that a request went out (so
 * the step opens on "sent" next time) and that the account is in (so the step is skipped; coming
 * back from Google without signing in forgets it, so the step shows again).
 *
 * Storage and fetch come in as arguments so tests run in Node.
 */
import { CLOUD_API_VERSION, CLOUD_PATHS } from './cloud-api'
import { cloudInit, cloudUrl } from './cloud-url'

export const TESTER_KEY = 'subsift-tester'
/** localStorage: a request went out from this device and the operator has not been heard from. */
export const SENT_KEY = 'subsift-tester-sent'

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function readFlag(store: Store, key: string): boolean {
  try {
    return store.getItem(key) === '1'
  } catch {
    return false
  }
}

function writeFlag(store: Store, key: string, on: boolean): void {
  try {
    if (on) store.setItem(key, '1')
    else store.removeItem(key)
  } catch {
    // Private mode: the step just shows again next time.
  }
}

/** True when this device was told its Google account is a registered test user. */
export const readTester = (store: Store) => readFlag(store, TESTER_KEY)
export const writeTester = (store: Store, on: boolean) => writeFlag(store, TESTER_KEY, on)

/** True when a request went out from this device. */
export const readSent = (store: Store) => readFlag(store, SENT_KEY)
export const writeSent = (store: Store, on: boolean) => writeFlag(store, SENT_KEY, on)

/**
 * What the server said: the request reached the operator (sent), or why not:
 * - invalid: it refused the email
 * - bad_passcode: wrong passcode; locked out for `retryAfter` seconds
 * - locked: still locked out after wrong passcodes, for `retryAfter` seconds
 * - rate_limited: too many requests
 * - unavailable: no answer, or the operator's channel did not take it
 */
export interface TesterReply {
  status: 'sent' | 'invalid' | 'bad_passcode' | 'locked' | 'rate_limited' | 'unavailable'
  retryAfter?: number
}

/** Asks the server to pass an email on to the operator, with the operator's passcode. */
export async function requestTester(
  email: string,
  passcode: string,
  fetchFn: typeof fetch = fetch,
): Promise<TesterReply> {
  let res: Response
  try {
    res = await fetchFn(
      cloudUrl(CLOUD_PATHS.testers),
      cloudInit({
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, passcode: passcode.trim() }),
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
    if (res.ok && j?.version === CLOUD_API_VERSION && j.status === 'sent') return { status: 'sent' }
    return { status: 'unavailable' }
  } catch {
    return { status: res.status === 429 ? 'rate_limited' : 'unavailable', retryAfter }
  }
}
