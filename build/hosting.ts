/**
 * What a hosted build needs beyond the app itself (docs/HOSTING.md "Cloudflare Pages + 백엔드 VM"):
 *
 * - `__PUBLIC_ORIGIN__`: SUBSIFT_PUBLIC_ORIGIN when it is a valid https origin, '' otherwise. Only
 *   a public build has it, so the app can tell "no server here" (dev server, a plain folder) from
 *   "the server should be here but isn't answering" (src/lib/cloud.ts `cloudUnreachable`).
 * - `__API_ORIGIN__`: SUBSIFT_API_ORIGIN, the operator's API on its own host (e.g.
 *   https://api.app.example.com), or '' when the API is on the app's own origin (the personal
 *   server, `npm run cloud`, review servers). The app calls that origin with CORS
 *   (src/lib/cloud-url.ts) and the CSP allows it in connect-src. Anything but an https origin
 *   fails the build.
 * - dist/_headers for Cloudflare Pages: the same security headers the cloud/ server sends.
 */
import type { Plugin } from 'vite'
import { pagesHeaders } from './security-headers.ts'

const HTTPS_ORIGIN_RE = /^https:\/\/[a-z0-9.-]+(:\d+)?$/i
const LOOPBACK_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i

/** The build's public origin (no trailing slash), or '' when unset or not https. */
export function publicOrigin(value: string | undefined): string {
  const origin = (value ?? '').trim().replace(/\/+$/, '')
  return HTTPS_ORIGIN_RE.test(origin) ? origin : ''
}

/**
 * The API origin (no trailing slash), or '' when unset. Throws for anything that is not an https
 * origin, so a typo fails the build instead of shipping an app that cannot reach its server.
 * `allowLoopback` (SUBSIFT_API_ORIGIN_LOOPBACK=1) also takes http://localhost or 127.0.0.1, for
 * trying the two-origin setup on one machine; a public build never sets it.
 */
export function apiOrigin(value: string | undefined, opts: { allowLoopback?: boolean } = {}) {
  const origin = (value ?? '').trim().replace(/\/+$/, '')
  if (!origin) return ''
  if (HTTPS_ORIGIN_RE.test(origin)) return origin
  if (opts.allowLoopback && LOOPBACK_ORIGIN_RE.test(origin)) return origin
  throw new Error(
    `SUBSIFT_API_ORIGIN must be an https origin without a path (e.g. https://api.app.example.com), got "${origin}"`,
  )
}

/** SUBSIFT_API_ORIGIN from the build environment (see apiOrigin). */
export function buildApiOrigin(env: Record<string, string | undefined> = process.env): string {
  return apiOrigin(env.SUBSIFT_API_ORIGIN, {
    allowLoopback: env.SUBSIFT_API_ORIGIN_LOOPBACK === '1',
  })
}

export function hosting(): Plugin {
  const api = buildApiOrigin()
  return {
    name: 'subsift:hosting',
    config: () => ({
      define: {
        __PUBLIC_ORIGIN__: JSON.stringify(publicOrigin(process.env.SUBSIFT_PUBLIC_ORIGIN)),
        __API_ORIGIN__: JSON.stringify(api),
      },
    }),
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source: pagesHeaders({
          adFrameOrigin: process.env.SUBSIFT_AD_FRAME_ORIGIN,
          apiOrigin: api,
        }),
      })
    },
  }
}
