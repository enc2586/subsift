/**
 * Google sign-in for bulk unsubscribe, browser side.
 *
 * Sign-in is the server's code flow (cloud/unsub.ts): the app navigates to `api/v1/auth/start`
 * (on the API's own host when it has one, src/lib/cloud-url.ts),
 * Google's consent page sends the browser to the server's callback, and the server sends it back
 * to the result screen with `?signin=ok|denied|scope|failed`. The access token stays on the
 * server; this page only holds an HttpOnly session cookie it cannot read. What the user was doing
 * (a retry or not) survives the round trip in sessionStorage.
 */

import { CLOUD_API_VERSION, CLOUD_PATHS, SIGN_IN_PARAM } from './cloud-api'
import type { SignInResult, UnsubAccount } from './cloud-api'
import { cloudInit, cloudUrl } from './cloud-url'
import { LocalizedError, msg } from './i18n/msg'
import type { MessageKey } from './i18n/core'

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>
const defaultFetch: FetchFn = (input, init) => globalThis.fetch(input, init)

// ---- Errors -------------------------------------------------------------------------------------

export type AuthErrorReason = 'access_denied' | 'scope_missing' | 'failed'

const AUTH_MESSAGES = {
  access_denied: 'auth.accessDenied',
  scope_missing: 'auth.scopeMissing',
  failed: 'auth.failed',
} as const satisfies Record<AuthErrorReason, MessageKey>

export class AuthError extends LocalizedError {
  readonly reason: AuthErrorReason
  constructor(reason: AuthErrorReason, detail?: string) {
    const m = msg(AUTH_MESSAGES[reason])
    super(detail ? msg('common.withDetail', { message: m, detail }) : m)
    this.name = 'AuthError'
    this.reason = reason
  }
}

/** What the callback's `?signin=` says, as an error (null = signed in). */
export function signInError(result: SignInResult): AuthError | null {
  if (result === 'ok') return null
  if (result === 'denied') return new AuthError('access_denied')
  if (result === 'scope') return new AuthError('scope_missing')
  return new AuthError('failed')
}

// ---- The round trip through Google --------------------------------------------------------------

const INTENT_KEY = 'subsift-signin'
/** An intent older than this is from an abandoned sign-in. */
const INTENT_TTL_MS = 15 * 60_000

export interface SignInIntent {
  /** The run is the retry of failed channels. */
  retry: boolean
}

let captured: SignInResult | null = null

/**
 * Reads `?signin=` from the address and removes it (the hash stays), so a reload does not repeat
 * it. Call once before the app mounts.
 */
export function captureSignInResult(loc: Location = location, hist: History = history): void {
  const params = new URLSearchParams(loc.search)
  const v = params.get(SIGN_IN_PARAM)
  if (v === null) return
  captured = v === 'ok' || v === 'denied' || v === 'scope' ? v : 'failed'
  params.delete(SIGN_IN_PARAM)
  const q = params.toString()
  hist.replaceState(hist.state, '', `${loc.pathname}${q ? `?${q}` : ''}${loc.hash}`)
}

/**
 * The sign-in that just came back, with what the user was doing before it; null when this page
 * load is not a return from sign-in (or the intent is gone). Consumed by the first call.
 */
export function takeSignInReturn(
  storage: Storage = sessionStorage,
  now: number = Date.now(),
): { result: SignInResult; intent: SignInIntent } | null {
  const result = captured
  captured = null
  let raw: string | null = null
  try {
    raw = storage.getItem(INTENT_KEY)
    storage.removeItem(INTENT_KEY)
  } catch {
    // Storage blocked: treat as no intent.
  }
  if (!result || !raw) return null
  try {
    const j = JSON.parse(raw) as { retry?: unknown; at?: unknown }
    if (typeof j.at !== 'number' || now - j.at > INTENT_TTL_MS || now < j.at) return null
    return { result, intent: { retry: j.retry === true } }
  } catch {
    return null
  }
}

/** Leaves for Google's consent page; the browser comes back to the result screen. */
export function startSignIn(
  intent: SignInIntent,
  storage: Storage = sessionStorage,
  go: (url: string) => void = (url) => location.assign(url),
): void {
  stopSignOutOnLeave()
  try {
    storage.setItem(INTENT_KEY, JSON.stringify({ retry: intent.retry, at: Date.now() }))
  } catch {
    // Without storage the return lands on the result screen and the user presses start again.
  }
  go(cloudUrl(CLOUD_PATHS.signIn))
}

// ---- Session ------------------------------------------------------------------------------------

/** The signed-in account, or `signedIn: false`. Throws AuthError('failed') when unreachable. */
export async function getAccount(fetchFn: FetchFn = defaultFetch): Promise<UnsubAccount> {
  let j: Partial<UnsubAccount> | null = null
  try {
    const res = await fetchFn(cloudUrl(CLOUD_PATHS.account), cloudInit({ cache: 'no-store' }))
    if (res.ok) j = (await res.json()) as Partial<UnsubAccount>
  } catch {
    // fall through
  }
  if (!j || j.version !== CLOUD_API_VERSION || typeof j.signedIn !== 'boolean') {
    throw new AuthError('failed')
  }
  return {
    version: CLOUD_API_VERSION,
    signedIn: j.signedIn,
    perDay: typeof j.perDay === 'number' ? j.perDay : 0,
    ...(j.signedIn
      ? {
          channel: j.channel ?? null,
          ...(typeof j.expiresAt === 'number' ? { expiresAt: j.expiresAt } : {}),
          ...(typeof j.leftToday === 'number' ? { leftToday: j.leftToday } : {}),
        }
      : {}),
  }
}

/** Ends the server session and revokes the token at Google. Never throws. */
export async function signOut(fetchFn: FetchFn = defaultFetch): Promise<void> {
  stopSignOutOnLeave()
  try {
    await fetchFn(cloudUrl(CLOUD_PATHS.signOut), cloudInit({ method: 'POST', keepalive: true }))
  } catch {
    // The session ends with the token within the hour anyway.
  }
}

let onLeave: (() => void) | null = null

/** While signed in: leaving the page ends the session too. */
export function signOutOnLeave(): void {
  if (onLeave || typeof window === 'undefined') return
  onLeave = () => {
    stopSignOutOnLeave()
    void signOut()
  }
  window.addEventListener('pagehide', onLeave)
}

function stopSignOutOnLeave(): void {
  if (!onLeave) return
  window.removeEventListener('pagehide', onLeave)
  onLeave = null
}
