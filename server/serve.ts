// Local HTTP server: static app from dist/ + the analysis API. node:http only.
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import http from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { createGunzip } from 'node:zlib'
import { API_PATHS } from '../src/lib/analysis.ts'
import type { ServerConfig } from '../src/lib/analysis.ts'
import { CSP_HEADER } from '../build/csp.ts'
import type { Ctx } from './analyze.ts'
import { resolveDist } from './config.ts'
import type { Config, Paths } from './config.ts'
import { Jobs } from './jobs.ts'
import type { JobsOptions } from './jobs.ts'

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
}

const MSG_NO_DIST = '앱이 빌드되지 않았습니다. `npm run build`를 먼저 실행하세요.'

export interface ServerOptions {
  config: Config
  paths: Paths
  distDir?: string
  fetch?: typeof fetch
  log?: (line: string) => void
  /** Override the port/host from the config (tests use port 0). */
  port?: number
  host?: string
  /** Start jobs (startup analysis, watcher, retry). Default true. */
  autoStart?: boolean
  jobs?: JobsOptions
}

export interface RunningServer {
  url: string
  port: number
  jobs: Jobs
  close: () => Promise<void>
}

/** Host header (without port) → allowed? DNS-rebinding defense. */
export function hostAllowed(hostHeader: string | undefined, extra: string[]): boolean {
  if (!hostHeader) return false
  const h = hostHeader.toLowerCase()
  const name = h.startsWith('[') ? h.slice(0, h.indexOf(']') + 1) : h.split(':')[0]
  if (['localhost', '127.0.0.1', '[::1]'].includes(name)) return true
  if (name.endsWith('.ts.net')) return true
  return extra.includes(name) || extra.includes(h)
}

function baseHeaders(res: ServerResponse) {
  res.setHeader('Content-Security-Policy', CSP_HEADER)
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Content-Type-Options', 'nosniff')
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const data = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
  })
  res.end(data)
}

function sendText(res: ServerResponse, status: number, text: string) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
  })
  res.end(text)
}

async function serveStatic(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  dist: string,
) {
  try {
    await stat(path.join(dist, 'index.html'))
  } catch {
    return sendText(res, 503, MSG_NO_DIST)
  }
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return sendText(res, 400, '잘못된 요청입니다.')
  }
  if (decoded.includes('\0') || decoded.includes('\\'))
    return sendText(res, 400, '잘못된 요청입니다.')
  let rel = path.posix.normalize(decoded).replace(/^\/+/, '')
  if (rel === '' || rel.endsWith('/')) rel += 'index.html'
  const file = path.join(dist, rel)
  if (rel.startsWith('..') || !file.startsWith(dist + path.sep) || rel === 'dev.html') {
    return sendText(res, 404, '찾을 수 없습니다.')
  }
  let s
  try {
    s = await stat(file)
  } catch {
    return sendText(res, 404, '찾을 수 없습니다.')
  }
  if (!s.isFile()) return sendText(res, 404, '찾을 수 없습니다.')
  const headers: Record<string, string | number> = {
    'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': s.size,
    // index.html, sw.js and the manifest must always revalidate; hashed assets never change
    'Cache-Control': rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  }
  res.writeHead(200, headers)
  if (req.method === 'HEAD') return res.end()
  createReadStream(file).pipe(res)
}

async function serveAnalysis(req: IncomingMessage, res: ServerResponse, file: string) {
  let size: number
  try {
    size = (await stat(file)).size
  } catch {
    return sendJson(res, 404, { error: '아직 분석 결과가 없습니다.' })
  }
  const gzipOk = /\bgzip\b/i.test(String(req.headers['accept-encoding'] ?? ''))
  if (gzipOk) {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Encoding': 'gzip',
      'Content-Length': size,
      'Cache-Control': 'no-store',
    })
    if (req.method === 'HEAD') return res.end()
    createReadStream(file).pipe(res)
  } else {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    if (req.method === 'HEAD') return res.end()
    createReadStream(file).pipe(createGunzip()).pipe(res)
  }
}

export async function startServer(opts: ServerOptions): Promise<RunningServer> {
  const { config, paths } = opts
  const dist = path.resolve(opts.distDir ?? resolveDist())
  const ctx: Ctx = { config, paths, fetch: opts.fetch, log: opts.log }
  const jobs = new Jobs(ctx, opts.jobs)
  const apiPrefix = '/api/'

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    baseHeaders(res)
    if (!hostAllowed(req.headers.host, config.allowedHosts)) {
      return sendText(res, 403, '허용되지 않은 호스트입니다.')
    }
    const origin = req.headers.origin
    if (origin) {
      let originHost = ''
      try {
        originHost = new URL(origin).host
      } catch {
        // invalid origin
      }
      if (originHost.toLowerCase() !== String(req.headers.host).toLowerCase()) {
        return sendText(res, 403, '허용되지 않은 출처입니다.')
      }
    }
    const method = req.method ?? 'GET'
    const pathname = new URL(req.url ?? '/', 'http://local').pathname
    const isGet = method === 'GET' || method === 'HEAD'

    if (pathname.startsWith(apiPrefix)) {
      const name = pathname.slice(1)
      if (name === API_PATHS.analyze) {
        if (method !== 'POST') {
          res.setHeader('Allow', 'POST')
          return sendJson(res, 405, { error: 'POST만 허용됩니다.' })
        }
        jobs.request('full')
        return sendJson(res, 202, { accepted: true })
      }
      const known: string[] = [API_PATHS.status, API_PATHS.analysis, API_PATHS.config]
      if (!known.includes(name)) return sendJson(res, 404, { error: '알 수 없는 API입니다.' })
      if (!isGet) {
        res.setHeader('Allow', 'GET, HEAD')
        return sendJson(res, 405, { error: 'GET만 허용됩니다.' })
      }
      if (name === API_PATHS.status) return sendJson(res, 200, await jobs.status())
      if (name === API_PATHS.config) {
        const body: ServerConfig = {
          oauthClientId: config.oauthClientId,
          hasApiKey: !!config.apiKey,
        }
        return sendJson(res, 200, body)
      }
      res.setHeader('Cache-Control', 'no-store')
      return serveAnalysis(req, res, paths.analysisFile)
    }

    if (!isGet) {
      res.setHeader('Allow', 'GET, HEAD')
      return sendText(res, 405, '허용되지 않은 메서드입니다.')
    }
    return serveStatic(req, res, pathname, dist)
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) sendText(res, 500, '서버 오류')
      else res.destroy()
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(opts.port ?? config.port, opts.host ?? config.host, resolve)
  })
  const addr = server.address() as AddressInfo
  const host = addr.address.includes(':') ? `[${addr.address}]` : addr.address
  if (opts.autoStart !== false) {
    jobs.start().catch((e: Error) => opts.log?.(`startup failed: ${e.message}`))
  }
  return {
    url: `http://${host}:${addr.port}`,
    port: addr.port,
    jobs,
    close: async () => {
      await jobs.close()
      server.closeAllConnections()
      await new Promise<void>((r) => server.close(() => r()))
    },
  }
}
