/**
 * Google Identity Services (GIS) token client, browser only.
 *
 * - The GIS script is loaded on demand (first press of "YouTube에서 구독 취소하기"), never on app start.
 * - The access token lives only in memory (the caller's variable/component state). It is never
 *   written to IndexedDB, localStorage, sessionStorage or the URL.
 * - No refresh token: the token client only issues short-lived access tokens.
 */

export const GIS_SRC = 'https://accounts.google.com/gsi/client'
export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube'

// ---- Minimal typing of the GIS surface we use ------------------------------------------------

interface GisTokenResponse {
  access_token?: string
  expires_in?: number | string
  scope?: string
  error?: string
  error_description?: string
}

interface GisErrorObject {
  type?: string
  message?: string
}

interface GisTokenClientConfig {
  client_id: string
  scope: string
  callback: (resp: GisTokenResponse) => void
  error_callback?: (err: GisErrorObject) => void
}

interface GisTokenClient {
  requestAccessToken(overrides?: { prompt?: string }): void
}

export interface GisOAuth2 {
  initTokenClient(config: GisTokenClientConfig): GisTokenClient
  revoke(token: string, done?: () => void): void
}

declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GisOAuth2 } }
  }
}

// ---- Errors -------------------------------------------------------------------------------------

export type AuthErrorReason =
  | 'no_client_id'
  | 'load_failed'
  | 'popup_closed'
  | 'popup_blocked'
  | 'access_denied'
  | 'scope_missing'
  | 'failed'

const AUTH_MESSAGES: Record<AuthErrorReason, string> = {
  no_client_id: '설정에서 OAuth 클라이언트 ID를 먼저 입력해 주세요.',
  load_failed: 'Google 로그인 스크립트를 불러오지 못했습니다. 네트워크를 확인해 주세요.',
  popup_closed: '로그인 창이 닫혀서 취소되었습니다. 다시 시도해 주세요.',
  popup_blocked: '로그인 창을 열지 못했습니다. 팝업 차단을 해제하고 다시 눌러 주세요.',
  access_denied: 'YouTube 권한을 허용하지 않아 구독 취소할 수 없습니다.',
  scope_missing: 'YouTube 관리 권한에 체크하지 않았습니다. 다시 로그인해 권한을 허용해 주세요.',
  failed: 'Google 로그인에 실패했습니다.',
}

export class AuthError extends Error {
  readonly reason: AuthErrorReason
  constructor(reason: AuthErrorReason, detail?: string) {
    super(detail ? `${AUTH_MESSAGES[reason]} (${detail})` : AUTH_MESSAGES[reason])
    this.name = 'AuthError'
    this.reason = reason
  }
}

// ---- Script loading ---------------------------------------------------------------------------

let loading: Promise<GisOAuth2> | null = null

function gis(): GisOAuth2 | undefined {
  return typeof window === 'undefined' ? undefined : window.google?.accounts?.oauth2
}

export function isGisLoaded(): boolean {
  return gis() !== undefined
}

/**
 * Loads the GIS client script once. Safe to call repeatedly; call it early in the click path
 * (e.g. on pointerdown) so that the popup can still open inside the user-gesture window.
 */
export function loadGis(): Promise<GisOAuth2> {
  const ready = gis()
  if (ready) return Promise.resolve(ready)
  loading ??= new Promise<GisOAuth2>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = GIS_SRC
    s.async = true
    s.onload = () => {
      const g = gis()
      if (g) resolve(g)
      else reject(new AuthError('load_failed'))
    }
    s.onerror = () => reject(new AuthError('load_failed'))
    document.head.appendChild(s)
  }).catch((err: unknown) => {
    loading = null
    throw err
  })
  return loading
}

// ---- Token ------------------------------------------------------------------------------------

export interface AccessToken {
  token: string
  /** Unix ms. */
  expiresAt: number
}

/** Tokens issued in this page and not yet revoked; revoked best-effort on page unload. */
const live = new Set<string>()
let unloadHooked = false

function hookUnload(): void {
  if (unloadHooked || typeof window === 'undefined') return
  unloadHooked = true
  window.addEventListener('pagehide', () => {
    for (const t of live) gis()?.revoke(t)
    live.clear()
  })
}

/**
 * Opens the Google consent popup and resolves with an access token for the `youtube` scope.
 * Must run from a user gesture: if GIS is not loaded yet it is loaded first, which normally
 * still fits inside the browser's transient-activation window.
 */
export async function requestAccessToken(clientId: string): Promise<AccessToken> {
  const id = clientId.trim()
  if (!id) throw new AuthError('no_client_id')
  const oauth2 = gis() ?? (await loadGis())
  return new Promise<AccessToken>((resolve, reject) => {
    let client: GisTokenClient
    try {
      client = oauth2.initTokenClient({
        client_id: id,
        scope: YOUTUBE_SCOPE,
        callback: (resp) => {
          if (resp.error) {
            reject(
              new AuthError(
                resp.error === 'access_denied' ? 'access_denied' : 'failed',
                resp.error === 'access_denied' ? undefined : resp.error,
              ),
            )
            return
          }
          const token = resp.access_token
          if (!token) {
            reject(new AuthError('failed'))
            return
          }
          if (resp.scope !== undefined && !resp.scope.split(' ').includes(YOUTUBE_SCOPE)) {
            oauth2.revoke(token)
            reject(new AuthError('scope_missing'))
            return
          }
          const secs = Number(resp.expires_in ?? 3600)
          live.add(token)
          hookUnload()
          resolve({ token, expiresAt: Date.now() + (Number.isFinite(secs) ? secs : 3600) * 1000 })
        },
        error_callback: (err) => {
          if (err.type === 'popup_closed') reject(new AuthError('popup_closed'))
          else if (err.type === 'popup_failed_to_open') reject(new AuthError('popup_blocked'))
          else reject(new AuthError('failed', err.type ?? err.message))
        },
      })
    } catch (err) {
      reject(new AuthError('failed', err instanceof Error ? err.message : undefined))
      return
    }
    client.requestAccessToken()
  })
}

/** Revokes the token at Google. Never throws; resolves when GIS reports done (or after 5 s). */
export function revoke(token: string): Promise<void> {
  live.delete(token)
  const oauth2 = gis()
  if (!oauth2 || !token) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const t = setTimeout(resolve, 5000)
    try {
      oauth2.revoke(token, () => {
        clearTimeout(t)
        resolve()
      })
    } catch {
      clearTimeout(t)
      resolve()
    }
  })
}
