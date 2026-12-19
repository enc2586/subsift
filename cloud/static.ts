// The built SPA from dist/. Routing is by URL hash, so there is no fallback to index.html. The
// static documents (terms.html, privacy.html) also answer without the extension.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { cspMeta } from '../build/csp.ts'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}

const CSP_META_RE = /(<meta http-equiv="Content-Security-Policy" content=")[^"]*(")/

export const MSG_NO_DIST = '앱이 빌드되지 않았어요. `npm run build`를 먼저 실행해 주세요.'

const text = (status: number, body: string, headers: Record<string, string> = {}) =>
  new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  })

async function read(file: string): Promise<Buffer<ArrayBuffer> | null> {
  try {
    return (await readFile(file)) as Buffer<ArrayBuffer>
  } catch {
    return null // missing, or a folder
  }
}

export interface StaticOptions {
  distDir: string
  /** When set, the pages' CSP <meta> is rewritten to allow the ad frame, whatever the build had. */
  adFrameOrigin: string
}

export async function serveStatic(
  method: string,
  pathname: string,
  o: StaticOptions,
): Promise<Response> {
  if (method !== 'GET' && method !== 'HEAD') {
    return text(405, '허용되지 않은 메서드예요.', { Allow: 'GET, HEAD' })
  }
  const dist = path.resolve(o.distDir)
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return text(400, '잘못된 요청이에요.')
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return text(400, '잘못된 요청이에요.')
  let rel = path.posix.normalize(decoded).replace(/^\/+/, '')
  if (rel === '' || rel.endsWith('/')) rel += 'index.html'
  // Pages without the extension: /terms and /privacy are the documents' public URLs (as on
  // Cloudflare Pages).
  if (!path.posix.extname(rel) && !(await read(path.join(dist, rel)))) rel += '.html'
  const file = path.join(dist, rel)
  // dev.html is the developer's table page, not part of the app.
  const hidden = !file.startsWith(dist + path.sep) || rel === 'dev.html'
  let body = hidden ? null : await read(file)
  if (!body) {
    return (await read(path.join(dist, 'index.html')))
      ? text(404, '찾을 수 없어요.')
      : text(503, MSG_NO_DIST)
  }
  const ext = path.extname(file).toLowerCase()
  if (ext === '.html' && o.adFrameOrigin) {
    const policy = cspMeta({ adFrameOrigin: o.adFrameOrigin })
    body = Buffer.from(body.toString('utf8').replace(CSP_META_RE, `$1${policy}$2`))
  }
  return new Response(method === 'HEAD' ? null : body, {
    headers: {
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'Content-Length': String(body.byteLength),
      // Hashed assets never change; everything else (index.html, sw.js, version.json, the
      // manifest, icons) is checked again each time.
      'Cache-Control': rel.startsWith('assets/')
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
    },
  })
}
