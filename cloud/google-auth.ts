// Google OAuth 2.0 for web servers (authorization code flow with PKCE), for bulk unsubscribe.
// The browser only sees Google's consent page and a session cookie; the code is exchanged here
// with the client secret, and the access token never leaves the server.
import { createHash, randomBytes } from 'node:crypto'
import type { FetchFn } from './youtube.ts'

export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube'
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke'
const TIMEOUT_MS = 10_000

/** A random url-safe string (state, PKCE verifier, session id). */
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url')

/** PKCE S256 challenge of a verifier. */
export const pkceChallenge = (verifier: string) =>
  createHash('sha256').update(verifier).digest('base64url')

export function consentUrl(o: {
  clientId: string
  redirectUri: string
  state: string
  verifier: string
}): string {
  const q = new URLSearchParams({
    client_id: o.clientId,
    redirect_uri: o.redirectUri,
    response_type: 'code',
    scope: YOUTUBE_SCOPE,
    // No refresh token: a sign-in lasts as long as its access token (about an hour).
    access_type: 'online',
    // Always the account chooser: the Takeout's account is often not the default one.
    prompt: 'select_account',
    state: o.state,
    code_challenge: pkceChallenge(o.verifier),
    code_challenge_method: 'S256',
  })
  return `${AUTH_URL}?${q}`
}

export interface GoogleToken {
  accessToken: string
  /** Unix ms. */
  expiresAt: number
  /** Whether the user left the YouTube permission checked. */
  hasScope: boolean
}

export class AuthFailure extends Error {
  readonly reason: string
  constructor(reason: string) {
    super(reason)
    this.name = 'AuthFailure'
    this.reason = reason
  }
}

export async function exchangeCode(
  o: {
    code: string
    verifier: string
    clientId: string
    clientSecret: string
    redirectUri: string
    now: number
  },
  fetchFn: FetchFn,
): Promise<GoogleToken> {
  let res: Response
  try {
    res = await fetchFn(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: o.code,
        client_id: o.clientId,
        client_secret: o.clientSecret,
        redirect_uri: o.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: o.verifier,
      }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new AuthFailure('network')
  }
  const body = (await res.json().catch(() => ({}))) as {
    access_token?: string
    expires_in?: number
    scope?: string
    error?: string
  }
  if (!res.ok || !body.access_token) throw new AuthFailure(body.error ?? `http${res.status}`)
  const secs = Number(body.expires_in ?? 3600)
  return {
    accessToken: body.access_token,
    expiresAt: o.now + (Number.isFinite(secs) && secs > 0 ? secs : 3600) * 1000,
    hasScope: body.scope === undefined || body.scope.split(' ').includes(YOUTUBE_SCOPE),
  }
}

/** Revokes a token at Google. Never throws. */
export async function revokeToken(token: string, fetchFn: FetchFn): Promise<void> {
  try {
    await fetchFn(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    // The token expires within the hour anyway.
  }
}
