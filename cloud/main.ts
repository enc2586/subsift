// Entry point of the hosted server: `node cloud/main.ts`. Configuration comes from the
// environment (cloud/env.example, docs/HOSTING.md).
import { mkdirSync } from 'node:fs'
import type { Server } from 'node:http'
import path from 'node:path'
import { serve } from '@hono/node-server'
import { pacificDay } from './channel-cache.ts'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import { createDiscord } from './discord.ts'
import { fakeYouTube } from './fake.ts'
import { MAX_AGE_MS } from './lookup.ts'
import { openStore } from './store.ts'
import type { Store } from './store.ts'

const PURGE_EVERY_MS = 6 * 3600_000
const SHUTDOWN_GRACE_MS = 8000

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`)

const { config, warnings, errors } = loadConfig(process.env)
for (const w of warnings) log(`warning: ${w}`)
if (errors.length) {
  for (const e of errors) console.error(`error: ${e}`)
  process.exit(1)
}

function open(): Store {
  // Made-up data must never reach the real cache.
  if (config.fake) return openStore(':memory:')
  try {
    mkdirSync(config.dataDir, { recursive: true })
    return openStore(path.join(config.dataDir, 'cloud.sqlite'))
  } catch (e) {
    console.error(
      `Cannot open the cache in DATA_DIR (${config.dataDir}): ${(e as Error).message}\n` +
        'Is the folder writable by this user?',
    )
    process.exit(1)
  }
}

const store = open()
const purge = () => {
  store.purge(Date.now() - MAX_AGE_MS, pacificDay(Date.now() - MAX_AGE_MS))
  // Per-account unsubscribe counts matter for the current Pacific day only.
  store.purgeAccounts(pacificDay(Date.now()))
}
purge()
const purgeTimer = setInterval(purge, PURGE_EVERY_MS)
purgeTimer.unref()

const app = createApp({
  config: config.app,
  store,
  fetch: config.fake ? fakeYouTube() : undefined,
  log,
  discord: createDiscord(config.app.discordWebhook, log),
})

const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, ({ port }) => {
  const enrichment = config.fake ? 'fake' : config.app.apiKey ? 'on' : 'off'
  log(
    `listening on http://${config.host}:${port} ` +
      `(enrichment ${enrichment}, ads ${config.app.ads.provider})`,
  )
}) as Server
// Time to receive a whole request; bodies are tiny.
server.requestTimeout = 30_000
server.on('error', (e) => {
  console.error(`Cannot listen on ${config.host}:${config.port}: ${e.message}`)
  process.exit(1)
})

let stopping = false
function shutdown() {
  if (stopping) return
  stopping = true
  log('shutting down')
  clearInterval(purgeTimer)
  server.close(() => {
    store.close()
    process.exit(0)
  })
  server.closeIdleConnections()
  setTimeout(() => server.closeAllConnections(), SHUTDOWN_GRACE_MS).unref()
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
