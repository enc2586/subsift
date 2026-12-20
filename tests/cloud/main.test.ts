import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it } from 'vitest'
import { start } from '../../cloud/main.ts'
import type { Running, StartDeps } from '../../cloud/main.ts'
import { openStore } from '../../cloud/store.ts'

const ENV = { YT_FAKE: '1', HOST: '127.0.0.1', PORT: '0' }

function harness(overrides: Partial<StartDeps> = {}) {
  const logs: string[] = []
  const errors: string[] = []
  const exits: number[] = []
  const proc = new EventEmitter()
  const deps: StartDeps = {
    log: (l) => logs.push(l),
    error: (l) => errors.push(l),
    exit: (code) => exits.push(code),
    process: proc as unknown as StartDeps['process'],
    ...overrides,
  }
  return { logs, errors, exits, proc, deps }
}

/** A cache whose purge always fails, like a full disk or a long lock. */
function brokenPurgeStore() {
  const store = openStore(':memory:')
  store.purge = () => {
    throw new RangeError('disk I/O error at /data/cloud.sqlite')
  }
  return store
}

const running: Running[] = []
afterEach(async () => {
  for (const r of running.splice(0)) {
    await new Promise<void>((resolve) => r.server.close(() => resolve()))
    r.server.closeAllConnections()
  }
})

async function health(port: number) {
  const res = await fetch(`http://127.0.0.1:${port}/api/v1/health`)
  return { status: res.status, body: await res.json() }
}

describe('start', () => {
  it('keeps answering when purge throws, at startup and on the timer', async () => {
    const h = harness({ openStore: brokenPurgeStore })
    const r = start(ENV, h.deps)!
    running.push(r)
    const port = await r.listening
    expect(await health(port)).toEqual({ status: 200, body: { ok: true } })
    r.purge() // what the 6-hour timer runs
    expect(await health(port)).toEqual({ status: 200, body: { ok: true } })
    expect(h.logs.filter((l) => l.startsWith('purge failed'))).toEqual([
      'purge failed: RangeError',
      'purge failed: RangeError',
    ])
    // The name only: the message (paths, values) stays out of the log.
    expect(h.logs.join('\n')).not.toContain('/data')
    expect(h.exits).toEqual([])
  })

  it('logs an uncaught exception by name, shuts down and exits non-zero', async () => {
    const h = harness()
    const r = start(ENV, h.deps)!
    running.push(r)
    await r.listening
    h.proc.emit('uncaughtException', new TypeError('secret detail'))
    await new Promise<void>((resolve) => r.server.once('close', () => resolve()))
    await new Promise((resolve) => setImmediate(resolve))
    expect(h.logs).toContain('uncaught exception: TypeError')
    expect(h.logs).toContain('shutting down')
    expect(h.logs.join('\n')).not.toContain('secret detail')
    expect(h.exits).toEqual([1])
    // Handlers are removed once it stops.
    expect(h.proc.listenerCount('uncaughtException')).toBe(0)
  })

  it('only logs an unhandled rejection', async () => {
    const h = harness()
    const r = start(ENV, h.deps)!
    running.push(r)
    const port = await r.listening
    h.proc.emit('unhandledRejection', new SyntaxError('secret detail'), Promise.resolve())
    expect(h.logs).toContain('unhandled rejection: SyntaxError')
    expect(h.logs.join('\n')).not.toContain('secret detail')
    expect(h.exits).toEqual([])
    expect(await health(port)).toEqual({ status: 200, body: { ok: true } })
  })

  it('shuts down cleanly on SIGTERM', async () => {
    const h = harness()
    const r = start(ENV, h.deps)!
    running.push(r)
    await r.listening
    h.proc.emit('SIGTERM')
    await new Promise<void>((resolve) => r.server.once('close', () => resolve()))
    await new Promise((resolve) => setImmediate(resolve))
    expect(h.exits).toEqual([0])
  })

  it('refuses to start with a production config error', () => {
    const h = harness()
    expect(start({ ...ENV, NODE_ENV: 'production' }, h.deps)).toBeUndefined()
    expect(h.errors).toEqual(['error: YT_FAKE must not be set with NODE_ENV=production'])
    expect(h.exits).toEqual([1])
    expect(h.proc.listenerCount('uncaughtException')).toBe(0)
  })

  it('exits when the cache cannot be opened', () => {
    const h = harness({
      openStore: () => {
        throw new Error('EACCES')
      },
    })
    expect(start(ENV, h.deps)).toBeUndefined()
    expect(h.errors.join('\n')).toContain('Cannot open the cache')
    expect(h.exits).toEqual([1])
  })
})

describe('node cloud/main.ts', () => {
  it('starts with made-up data on 127.0.0.1 and stops on SIGTERM', async () => {
    // Only what the server needs: no NODE_ENV (vitest sets it) and no real keys.
    const child = spawn(process.execPath, ['cloud/main.ts'], {
      env: { PATH: process.env.PATH, ...ENV },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    try {
      let out = ''
      const port = await new Promise<number>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no listening line: ${out}`)), 15_000)
        child.stdout.on('data', (chunk: Buffer) => {
          out += chunk.toString()
          const m = /listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(out)
          if (m) {
            clearTimeout(timer)
            resolve(Number(m[1]))
          }
        })
        child.once('exit', (code) => reject(new Error(`exited ${code}: ${out}`)))
      })
      expect(await health(port)).toEqual({ status: 200, body: { ok: true } })
      const exited = new Promise<number | null>((resolve) => child.once('exit', resolve))
      child.kill('SIGTERM')
      expect(await exited).toBe(0)
    } finally {
      // Only this test's own child, if it is still there.
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    }
  }, 30_000)
})
