/**
 * Test-user registration, for a server whose Google sign-in is in "Testing" (CloudConfig
 * oauthTesting). Google lets only the accounts the operator added as test users through, so before
 * the first sign-in the app asks people to get their Google account registered and offers a
 * ready-made request to the operator's contact (VITE_CONTACT_URL).
 *
 * The app never reads or sends the email itself: a mailto: contact gets a draft the person
 * completes in their own mail app, any other contact just opens. Once someone says they are
 * registered, this device remembers it (localStorage) and the step is skipped; coming back from
 * Google without signing in forgets it, so the step shows again.
 *
 * Pure: storage goes through a `Storage`-like argument so tests run in Node.
 */

export const TESTER_KEY = 'subsift-tester'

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

/**
 * Where "ask to be registered" goes: a mailto: contact with the subject and body filled in, an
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
