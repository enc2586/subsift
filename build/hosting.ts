/**
 * What a hosted build needs beyond the app itself (docs/HOSTING.md "Cloudflare Pages + 백엔드 VM"):
 *
 * - `__PUBLIC_ORIGIN__`: SUBSIFT_PUBLIC_ORIGIN when it is a valid https origin, '' otherwise. Only
 *   a public build has it, so the app can tell "no server here" (dev server, a plain folder) from
 *   "the server should be here but isn't answering" (src/lib/cloud.ts `cloudUnreachable`).
 * - dist/_headers for Cloudflare Pages: the same security headers the cloud/ server sends.
 */
import type { Plugin } from 'vite'
import { pagesHeaders } from './security-headers.ts'

/** The build's public origin (no trailing slash), or '' when unset or not https. */
export function publicOrigin(value: string | undefined): string {
  const origin = (value ?? '').trim().replace(/\/+$/, '')
  return /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin) ? origin : ''
}

export function hosting(): Plugin {
  return {
    name: 'subsift:hosting',
    config: () => ({
      define: {
        __PUBLIC_ORIGIN__: JSON.stringify(publicOrigin(process.env.SUBSIFT_PUBLIC_ORIGIN)),
      },
    }),
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source: pagesHeaders({ adFrameOrigin: process.env.SUBSIFT_AD_FRAME_ORIGIN }),
      })
    },
  }
}
