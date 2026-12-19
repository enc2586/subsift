/**
 * Where the app finds the server's `api/v1/*` (src/lib/cloud-api.ts CLOUD_PATHS).
 *
 * Most builds call their own origin with relative paths: the personal server, `npm run cloud` and
 * review servers serve the app and the API together. The public build on Cloudflare Pages has its
 * API on its own host (SUBSIFT_API_ORIGIN, build/hosting.ts), e.g. https://api.app.example.com.
 * There the app sends CORS requests with credentials so the session cookie of bulk unsubscribe
 * goes along; the two hosts are one site, so the browser treats that cookie as first-party
 * (docs/HOSTING.md "쿠키").
 */

declare const __API_ORIGIN__: string

/** The API's origin when it is not the app's own (no trailing slash); '' otherwise. */
export const API_ORIGIN: string = typeof __API_ORIGIN__ === 'string' ? __API_ORIGIN__ : ''

/** The URL of a CLOUD_PATHS entry: relative on the app's origin, absolute on the API's own. */
export function cloudUrl(path: string, apiOrigin: string = API_ORIGIN): string {
  return apiOrigin ? `${apiOrigin}/${path}` : path
}

/** fetch() options for the server: same-origin as given, or CORS with the cookie. */
export function cloudInit(init: RequestInit = {}, apiOrigin: string = API_ORIGIN): RequestInit {
  return apiOrigin ? { ...init, mode: 'cors', credentials: 'include' } : init
}
