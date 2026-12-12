import { copyFile, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CSP_HEADER } from '../../build/csp.ts'
import { DEFAULT_CONFIG, makePaths } from '../../server/config.ts'
import type { Config } from '../../server/config.ts'
import { hostAllowed, startServer } from '../../server/serve.ts'
import type { RunningServer } from '../../server/serve.ts'

let dir: string
let dist: string
let server: RunningServer | null = null

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'subsift-srv-'))
  dist = path.join(dir, 'dist')
})
afterEach(async () => {
  await server?.close()
  server = null
  await rm(dir, { recursive: true, force: true })
})

async function start(over: Partial<Config> = {}) {
  const config: Config = { ...DEFAULT_CONFIG, inbox: 'inbox', ...over }
  const paths = makePaths(dir, config)
  server = await startServer({
    config,
    paths,
    distDir: dist,
    port: 0,
    jobs: { watch: false, retryEveryMs: 0 },
  })
  return { paths, url: server.url }
}

async function makeDist() {
  await mkdir(path.join(dist, 'assets'), { recursive: true })
  await writeFile(path.join(dist, 'index.html'), '<!doctype html><title>x</title>')
  await writeFile(path.join(dist, 'dev.html'), 'dev')
  await writeFile(path.join(dist, 'sw.js'), '//sw')
  await writeFile(path.join(dist, 'manifest.webmanifest'), '{}')
  await writeFile(path.join(dist, 'assets', 'app-abc.js'), 'console.log(1)')
  await writeFile(path.join(dir, 'secret.txt'), 'secret')
}

/** Raw request so the Host header and path are sent exactly as given. */
function raw(
  base: string,
  p: string,
  opts: { method?: string; host?: string; headers?: Record<string, string> } = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  const u = new URL(base)
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: u.hostname,
        port: u.port,
        path: p,
        method: opts.method ?? 'GET',
        headers: { ...(opts.host ? { host: opts.host } : {}), ...opts.headers },
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        )
      },
    )
    req.on('error', reject)
    req.end()
  })
}

describe('hostAllowed', () => {
  it('allows loopback, tailnet and configured hosts', () => {
    for (const h of [
      'localhost:4180',
      '127.0.0.1',
      '[::1]:4180',
      'pc.tail1234.ts.net',
      'My.Box:8443',
    ]) {
      expect(hostAllowed(h, ['my.box'])).toBe(true)
    }
    for (const h of ['evil.example', 'evil.ts.net.example', '', undefined]) {
      expect(hostAllowed(h, [])).toBe(false)
    }
  })
})

describe('server', () => {
  it('returns 503 with a hint when dist is missing', async () => {
    const { url } = await start()
    const r = await raw(url, '/')
    expect(r.status).toBe(503)
    expect(r.body.toString()).toContain('npm run build')
  })

  it('serves static files with cache headers and security headers', async () => {
    await makeDist()
    const { url } = await start()
    const index = await raw(url, '/')
    expect(index.status).toBe(200)
    expect(index.headers['content-type']).toContain('text/html')
    expect(index.headers['cache-control']).toBe('no-cache')
    expect(index.headers['content-security-policy']).toBe(CSP_HEADER)
    expect(index.headers['referrer-policy']).toBe('no-referrer')
    expect(index.headers['x-content-type-options']).toBe('nosniff')
    expect(Object.keys(index.headers).some((k) => k.startsWith('access-control'))).toBe(false)
    const asset = await raw(url, '/assets/app-abc.js')
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable')
    expect(asset.headers['content-type']).toContain('text/javascript')
    expect((await raw(url, '/manifest.webmanifest')).headers['content-type']).toBe(
      'application/manifest+json',
    )
    expect((await raw(url, '/sw.js')).headers['cache-control']).toBe('no-cache')
  })

  it('hides dev.html and blocks path traversal', async () => {
    await makeDist()
    const { url } = await start()
    expect((await raw(url, '/dev.html')).status).toBe(404)
    for (const p of [
      '/../secret.txt',
      '/%2e%2e/secret.txt',
      '/assets/..%2f..%2fsecret.txt',
      '/..%5csecret.txt',
      '/%00',
    ]) {
      const r = await raw(url, p)
      expect([400, 404]).toContain(r.status)
      expect(r.body.toString()).not.toContain('secret')
    }
  })

  it('rejects unknown hosts and foreign origins', async () => {
    await makeDist()
    const { url } = await start()
    expect((await raw(url, '/', { host: 'evil.example' })).status).toBe(403)
    expect((await raw(url, '/api/status', { host: 'evil.example' })).status).toBe(403)
    const port = new URL(url).port
    expect((await raw(url, '/api/status', { host: `localhost:${port}` })).status).toBe(200)
    const cross = await raw(url, '/api/analyze', {
      method: 'POST',
      headers: { origin: 'https://evil.example' },
    })
    expect(cross.status).toBe(403)
  })

  it('serves config without the API key', async () => {
    const { url } = await start({
      apiKey: 'test-key',
      oauthClientId: 'test-client.apps.googleusercontent.com',
    })
    const r = await raw(url, '/api/config')
    expect(r.headers['cache-control']).toBe('no-store')
    expect(JSON.parse(r.body.toString())).toEqual({
      oauthClientId: 'test-client.apps.googleusercontent.com',
      hasApiKey: true,
    })
    expect(r.body.toString()).not.toContain('test-key')
  })

  it('serves status and analysis (404 before, gzip or plain after)', async () => {
    await makeDist()
    const { url, paths } = await start()
    const status = JSON.parse((await raw(url, '/api/status')).body.toString())
    expect(status).toMatchObject({
      version: 1,
      state: 'idle',
      analysis: null,
      inboxHasTakeout: false,
      inbox: 'inbox',
    })
    const none = await raw(url, '/api/analysis')
    expect(none.status).toBe(404)
    expect(none.headers['content-type']).toContain('application/json')

    await mkdir(paths.outDir, { recursive: true })
    await writeFile(paths.analysisFile, gzipSync(JSON.stringify({ version: 1, id: 'abc' })))
    const gz = await raw(url, '/api/analysis', { headers: { 'accept-encoding': 'gzip' } })
    expect(gz.status).toBe(200)
    expect(gz.headers['content-encoding']).toBe('gzip')
    expect(gz.headers['cache-control']).toBe('no-store')
    expect(JSON.parse(gunzipSync(gz.body).toString()).id).toBe('abc')
    const plain = await raw(url, '/api/analysis', { headers: { 'accept-encoding': 'identity' } })
    expect(plain.headers['content-encoding']).toBeUndefined()
    expect(JSON.parse(plain.body.toString()).id).toBe('abc')
  })

  it('handles methods and unknown API paths', async () => {
    await makeDist()
    const { url } = await start()
    expect((await raw(url, '/api/nope')).status).toBe(404)
    expect((await raw(url, '/api/status', { method: 'POST' })).status).toBe(405)
    expect((await raw(url, '/api/analyze')).status).toBe(405)
    expect((await raw(url, '/', { method: 'DELETE' })).status).toBe(405)
  })

  it('POST /api/analyze returns 202 and reports the error when the inbox is empty', async () => {
    await makeDist()
    const { url } = await start()
    const r = await raw(url, '/api/analyze', { method: 'POST' })
    expect(r.status).toBe(202)
    expect(r.headers['cache-control']).toBe('no-store')
    await server!.jobs.idle()
    const status = JSON.parse((await raw(url, '/api/status')).body.toString())
    expect(status.state).toBe('error')
    expect(status.message).toContain('Takeout 파일이 없습니다')
  })
})

describe('startup job', () => {
  it('analyzes the inbox at startup and serves the result', async () => {
    const config: Config = { ...DEFAULT_CONFIG, inbox: 'inbox' }
    const paths = makePaths(dir, config)
    await mkdir(paths.inbox, { recursive: true })
    await copyFile(
      path.resolve(import.meta.dirname, '../fixtures/takeout-ko.zip'),
      path.join(paths.inbox, 'takeout-ko.zip'),
    )
    server = await startServer({
      config,
      paths,
      distDir: dist,
      port: 0,
      jobs: { watch: false, retryEveryMs: 0 },
    })
    // start() is async: wait until the run has begun, then until it is done
    for (let i = 0; i < 100 && !(await server.jobs.status()).analysis; i++) {
      await server.jobs.idle()
      await new Promise((r) => setTimeout(r, 20))
    }
    const status = JSON.parse((await raw(server.url, '/api/status')).body.toString())
    expect(status.state).toBe('idle')
    expect(status.inboxHasTakeout).toBe(true)
    expect(status.analysis.sourceName).toBe('takeout-ko.zip')
    const a = await raw(server.url, '/api/analysis', { headers: { 'accept-encoding': 'gzip' } })
    const body = JSON.parse(gunzipSync(a.body).toString())
    expect(body.id).toBe(status.analysis.id)
    expect(body.subscriptions.length).toBeGreaterThan(0)
  })
})
