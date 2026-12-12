/**
 * Content-Security-Policy for Subsift (SPEC "개인정보 제약 2").
 *
 * Single source of truth: vite.config.ts injects it into every HTML page as a <meta> tag, and
 * docs/DEPLOY.md shows the same policy as a server header. Keep both in sync via
 * `node build/print-csp.ts`.
 */

export const CSP_DIRECTIVES: Record<string, string[]> = {
  'default-src': ["'self'"],
  // GIS token client is loaded on demand from accounts.google.com (M5).
  'script-src': ["'self'", 'https://accounts.google.com'],
  // Google APIs only. 'self' also covers the Vite dev server's HMR WebSocket (CSP3).
  'connect-src': ["'self'", 'https://www.googleapis.com', 'https://oauth2.googleapis.com'],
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

export const CSP_META = serialize(CSP_DIRECTIVES)
export const CSP_HEADER = serialize({ ...CSP_DIRECTIVES, ...HEADER_ONLY_DIRECTIVES })
