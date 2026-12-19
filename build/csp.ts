/**
 * Content-Security-Policy for Subsift (SPEC "개인정보 제약 2").
 *
 * Single source of truth: vite.config.ts injects it into every HTML page as a <meta> tag, and
 * docs/DEPLOY.md shows the same policy as a server header. Keep both in sync via
 * `node build/print-csp.ts`.
 */

export const CSP_DIRECTIVES: Record<string, string[]> = {
  'default-src': ["'self'"],
  'script-src': ["'self'"],
  // Our own server only: lookups and bulk unsubscribe both go through it, and Google sign-in is
  // a page navigation, not a request. 'self' also covers the Vite dev server's HMR WebSocket. A
  // build whose API is on its own host (CspOptions.apiOrigin) adds that one origin.
  'connect-src': ["'self'"],
  // Channel avatars (yt3.ggpht.com, *.googleusercontent.com) and video thumbnails (i.ytimg.com).
  'img-src': [
    "'self'",
    'data:',
    'https://yt3.ggpht.com',
    'https://*.googleusercontent.com',
    'https://i.ytimg.com',
  ],
  // Svelte templates contain static style attributes, and Vite dev injects <style> tags.
  'style-src': ["'self'", "'unsafe-inline'"],
  'font-src': ["'self'"],
  'worker-src': ["'self'"],
  'manifest-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'none'"],
}

/** Directives that browsers ignore in a <meta> tag; only valid as a real HTTP header. */
export const HEADER_ONLY_DIRECTIVES: Record<string, string[]> = {
  'frame-ancestors': ["'none'"],
}

function serialize(d: Record<string, string[]>): string {
  return Object.entries(d)
    .map(([k, v]) => `${k} ${v.join(' ')}`)
    .join('; ')
}

export interface CspOptions {
  /**
   * Origin of the hosted ad frame (AdsConfig.frameOrigin), e.g. https://ads.example.com. Adds it
   * to frame-src so the sandboxed ad iframe may load; nothing else about the policy changes.
   */
  adFrameOrigin?: string
  /**
   * Origin of the operator's API when it is not the app's own (SUBSIFT_API_ORIGIN, build/hosting.ts),
   * e.g. https://api.app.example.com. Added to connect-src; nothing else changes.
   */
  apiOrigin?: string
}

const HTTPS_ORIGIN_RE = /^https:\/\/[a-z0-9.-]+(:\d+)?$/i
/** Plain http on this machine only: a local check of the two-origin setup (build/hosting.ts). */
const LOOPBACK_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i

/** Directives with the options applied. Unknown origins are dropped rather than trusted. */
export function cspDirectives(opts: CspOptions = {}): Record<string, string[]> {
  const d: Record<string, string[]> = { ...CSP_DIRECTIVES }
  const origin = opts.adFrameOrigin?.trim()
  if (origin && HTTPS_ORIGIN_RE.test(origin)) d['frame-src'] = [origin]
  const api = opts.apiOrigin?.trim()
  if (api && (HTTPS_ORIGIN_RE.test(api) || LOOPBACK_ORIGIN_RE.test(api))) {
    d['connect-src'] = [...CSP_DIRECTIVES['connect-src'], api]
  }
  return d
}

/** Meta-tag policy (no header-only directives). */
export function cspMeta(opts: CspOptions = {}): string {
  return serialize(cspDirectives(opts))
}

/** HTTP header policy. */
export function cspHeader(opts: CspOptions = {}): string {
  return serialize({ ...cspDirectives(opts), ...HEADER_ONLY_DIRECTIVES })
}

export const CSP_META = cspMeta()
export const CSP_HEADER = cspHeader()
