import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { cspMeta } from '../../build/csp.ts'
import { createApp } from '../../cloud/app.ts'
import { loadConfig } from '../../cloud/config.ts'
import type { AppConfig } from '../../cloud/config.ts'
import { openStore } from '../../cloud/store.ts'
import type { FetchFn } from '../../cloud/youtube.ts'

export const channelId = (i: number) => `UC${String(i).padStart(22, '0')}`
export const videoId = (i: number) => `v${String(i).padStart(10, '0')}`
export const channelIds = (n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => channelId(from + i))
export const videoIds = (n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => videoId(from + i))

/** Noon Pacific time, so a few hours of test time stay on one quota day. */
export const NOW = Date.parse('2026-06-15T19:00:00Z')

export interface FakeApi {
  fetch: FetchFn
  /** Endpoint of every call, in order. */
  calls: string[]
  /** When set, calls to this endpoint ('*' = all) fail like YouTube does. */
  fail?: { endpoint: string; status: number; reason: string }
  /** Ids YouTube does not know. */
  missing: Set<string>
  /** Awaited before every answer. */
  gate?: Promise<void>
}

export function fakeApi(): FakeApi {
  const api: FakeApi = {
    calls: [],
    missing: new Set(),
    fetch: async (input) => {
      const url = new URL(String(input))
      const endpoint = url.pathname.split('/').pop()!
      api.calls.push(endpoint)
      await api.gate
      const fail = api.fail
      if (fail && (fail.endpoint === '*' || fail.endpoint === endpoint)) {
        return Response.json(
          { error: { errors: [{ reason: fail.reason }], message: 'nope' } },
          { status: fail.status },
        )
      }
      const ids = (url.searchParams.get('id')?.split(',') ?? []).filter((x) => !api.missing.has(x))
      if (endpoint === 'channels') {
        return Response.json({
          items: ids.map((id) => ({
            id,
            snippet: { customUrl: 'handle', publishedAt: '2015-01-01T00:00:00Z' },
            statistics: { subscriberCount: '12', videoCount: '3' },
          })),
        })
      }
      if (endpoint === 'playlistItems') {
        const n = url.searchParams.get('playlistId')!.slice(-6)
        return Response.json({
          items: [1, 2].map((i) => ({
            snippet: { title: `video ${i}` },
            contentDetails: {
              videoId: `u${i}_${n}_${'x'.repeat(10)}`.slice(0, 11),
              videoPublishedAt: new Date(NOW - i * 86400_000).toISOString(),
            },
          })),
        })
      }
      return Response.json({
        items: ids.map((id) => ({
          id,
          contentDetails: { duration: 'PT1M5S' },
          statistics: { viewCount: '7' },
        })),
      })
    },
  }
  return api
}

export interface Setup {
  app: ReturnType<typeof createApp>
  api: FakeApi
  store: ReturnType<typeof openStore>
  clock: { now: number }
  logs: string[]
  /** What went to the operator's Discord (each post's messages, in order); set ok to fail it. */
  discord: { posts: string[][]; ok: boolean }
  /** Change before a request to act as another client. */
  peer: { address: string }
}

export function setup(env: Record<string, string> = {}): Setup {
  const { config } = loadConfig({ YT_API_KEY: 'test-key', ...env })
  const api = fakeApi()
  const store = openStore(':memory:')
  const clock = { now: NOW }
  const peer = { address: '203.0.113.1' }
  const logs: string[] = []
  const discord = { posts: [] as string[][], ok: true }
  const app = createApp({
    config: config.app satisfies AppConfig,
    store,
    fetch: api.fetch,
    now: () => clock.now,
    socketAddress: () => peer.address,
    log: (l) => logs.push(l),
    discord: async (messages) => {
      if (!discord.ok) return false
      discord.posts.push(messages)
      return true
    },
  })
  return { app, api, store, clock, logs, discord, peer }
}

export function post(
  s: Setup,
  route: 'channels' | 'videos',
  body: unknown,
  headers: Record<string, string> = {},
) {
  return s.app.request(`/api/v1/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

export async function makeDist(): Promise<{ dir: string; remove: () => Promise<void> }> {
  const dir = await mkdtemp(path.join(tmpdir(), 'subsift-cloud-'))
  await mkdir(path.join(dir, 'assets'))
  const html =
    '<!doctype html><html><head><meta charset="UTF-8" />' +
    `<meta http-equiv="Content-Security-Policy" content="${cspMeta()}" />` +
    `<title>Subsift</title></head><body>${'<p>app</p>'.repeat(200)}</body></html>`
  await writeFile(path.join(dir, 'index.html'), html)
  await writeFile(path.join(dir, 'dev.html'), html)
  await writeFile(path.join(dir, 'terms.html'), html)
  await writeFile(path.join(dir, 'sw.js'), '// sw')
  await writeFile(path.join(dir, 'version.json'), '{}')
  await writeFile(path.join(dir, 'manifest.webmanifest'), '{}')
  await writeFile(path.join(dir, 'assets', 'app-abc.js'), 'export {}\n'.repeat(500))
  return { dir, remove: () => rm(dir, { recursive: true, force: true }) }
}
