// Entry point of the hosted server: `node cloud/main.ts`. Configuration comes from the
// environment (cloud/env.example, docs/HOSTING.md). `start` is exported for tests/cloud/main.test.ts.
import { mkdirSync } from 'node:fs'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { pacificDay } from './channel-cache.ts'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import type { ServerEnvConfig } from './config.ts'
import { createDiscord } from './discord.ts'
import { fakeYouTube } from './fake.ts'
import { MAX_AGE_MS } from './lookup.ts'
import { openStore } from './store.ts'
import type { Store } from './store.ts'

const PURGE_EVERY_MS = 6 * 3600_000
const SHUTDOWN_GRACE_MS = 8000

type Env = Record<string, string | undefined>

/** The process-wide hooks `start` uses; tests pass stand-ins. */
export interface StartDeps {
  log?: (line: string) => void
  error?: (line: string) => void
  exit?: (code: number) => void
  /** Where the crash handlers go (`process` by default). */
  process?: Pick<NodeJS.Process, 'on' | 'off'>
  /** Opens the cache (by default SQLite in DATA_DIR, or memory with YT_FAKE). */
  openStore?: (config: ServerEnvConfig) => Store
}

export interface Running {
  server: Server
  store: Store
  /** Resolves with the port once the server listens (PORT=0 picks a free one). */
  listening: Promise<number>
  /** Runs one purge now, inside the same error boundary as the timer. */
  purge: () => void
  /** Stops listening, closes the cache and exits with `code`. */
  shutdown: (code?: number) => void
}

const timestamped = (line: string) => console.log(`${new Date().toISOString()} ${line}`)

function defaultStore(config: ServerEnvConfig): Store {
  // Made-up data must never reach the real cache.
  if (config.fake) return openStore(':memory:')
  mkdirSync(config.dataDir, { recursive: true })
  return openStore(path.join(config.dataDir, 'cloud.sqlite'))
}

/** Starts the server; undefined when the configuration or the cache stops it (after `exit(1)`). */
export function start(env: Env, deps: StartDeps = {}): Running | undefined {
  const log = deps.log ?? timestamped
  const error = deps.error ?? ((line: string) => console.error(line))
  const exit = deps.exit ?? ((code: number) => process.exit(code))
  const proc = deps.process ?? process

  const { config, warnings, errors } = loadConfig(env)
  for (const w of warnings) log(`warning: ${w}`)
  if (errors.length) {
    for (const e of errors) error(`error: ${e}`)
    exit(1)
    return undefined
  }

  let store: Store
  try {
    store = (deps.openStore ?? defaultStore)(config)
  } catch (e) {
    error(
      `Cannot open the cache in DATA_DIR (${config.dataDir}): ${(e as Error).message}\n` +
        'Is the folder writable by this user?',
    )
    exit(1)
    return undefined
  }

  // Timer callbacks run outside any request, so a throw there would end the process: every one
  // goes through this boundary. Only the error's name is logged (a message could quote paths).
  const purge = () => {
    try {
      store.purge(Date.now() - MAX_AGE_MS, pacificDay(Date.now() - MAX_AGE_MS))
      // Per-account unsubscribe counts matter for the current Pacific day only.
      store.purgeAccounts(pacificDay(Date.now()))
    } catch (e) {
      log(`purge failed: ${(e as Error)?.name ?? 'unknown'}`)
    }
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

  let listened: (port: number) => void = () => {}
  const listening = new Promise<number>((resolve) => (listened = resolve))
  const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
    const { port } = info as AddressInfo
    const enrichment = config.fake ? 'fake' : config.app.apiKey ? 'on' : 'off'
    log(
      `listening on http://${config.host}:${port} ` +
        `(enrichment ${enrichment}, ads ${config.app.ads.provider})`,
    )
    listened(port)
  }) as Server
  // Time to receive a whole request; bodies are tiny.
  server.requestTimeout = 30_000
  server.on('error', (e) => {
    error(`Cannot listen on ${config.host}:${config.port}: ${e.message}`)
    exit(1)
  })

  let stopping = false
  function shutdown(code = 0) {
    if (stopping) return
    stopping = true
    log('shutting down')
    clearInterval(purgeTimer)
    proc.off('SIGTERM', onSignal)
    proc.off('SIGINT', onSignal)
    proc.off('uncaughtException', onUncaught)
    proc.off('unhandledRejection', onRejection)
    server.close(() => {
      try {
        store.close()
      } finally {
        exit(code)
      }
    })
    server.closeIdleConnections()
    setTimeout(() => server.closeAllConnections(), SHUTDOWN_GRACE_MS).unref()
    // Whatever is stuck, the process does not outlive the grace period by much.
    setTimeout(() => exit(code), SHUTDOWN_GRACE_MS + 2000).unref()
  }
  const onSignal = () => shutdown(0)
  // State after an uncaught exception is unknown: stop (the container restarts) instead of
  // serving on. A rejection nobody awaited is only logged.
  const onUncaught = (e: unknown) => {
    log(`uncaught exception: ${(e as Error)?.name ?? 'unknown'}`)
    shutdown(1)
  }
  const onRejection = (e: unknown) => {
    log(`unhandled rejection: ${(e as Error)?.name ?? 'unknown'}`)
  }
  proc.on('SIGTERM', onSignal)
  proc.on('SIGINT', onSignal)
  proc.on('uncaughtException', onUncaught)
  proc.on('unhandledRejection', onRejection)

  return { server, store, listening, purge, shutdown }
}

// import.meta.main is Node 24.2+; before that, compare the script path.
const isEntry =
  import.meta.main ??
  (!!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
if (isEntry) start(process.env)
