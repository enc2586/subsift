/**
 * `npm run e2e`: Playwright, but at most E2E_SLOTS runs at once on this machine (default 2).
 *
 * Agents in several worktrees start e2e together. Each run starts a few browsers and two Vite
 * servers; five at once filled 16 GB, everything slowed down, and timeouts failed tests that pass
 * on their own. One at a time made runs queue for minutes. On this 10-core Mac two at once clears
 * a queue fastest (about 2.6 min a run, 1.9 alone); three took 4.6 min a run and four 7.4 min.
 *
 *   node scripts/e2e.ts [playwright test args]   e.g. npm run e2e -- flow --project=desktop
 *
 * A slot is a folder under ~/.cache/subsift/e2e-slots/ (E2E_SLOT_DIR). mkdir is atomic, so only one
 * process can take a slot; owner.json says who holds it. A slot whose owner is no longer running
 * (killed with SIGKILL, machine slept…) is taken back by the next run.
 *
 * Playwright runs in its own process group. When it ends, or this script gets Ctrl-C / SIGTERM,
 * only that group is stopped, so nobody needs `pkill -f` and other sessions' browsers stay alive.
 * On CI there is one job per machine, so the slot is skipped.
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { constants, homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

type Owner = { pid: number; cwd: string; started: string }

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const SLOT_DIR = process.env.E2E_SLOT_DIR || join(homedir(), '.cache', 'subsift', 'e2e-slots')
const SLOTS = Math.max(1, Math.floor(Number(process.env.E2E_SLOTS)) || 2)
const POLL_MS = 2000
/** A slot folder without owner.json is a run that is just starting, unless it is older than this. */
const STARTING_MS = 10_000

function code(e: unknown): string | undefined {
  return (e as { code?: string }).code
}

/** True while `pid` is a run of this script (a reused PID belongs to some other program). */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0)
  } catch (e) {
    if (code(e) !== 'EPERM') return false
  }
  try {
    return execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).includes(
      'e2e.ts',
    )
  } catch {
    return false
  }
}

function readOwner(slot: string): Owner | null {
  try {
    return JSON.parse(readFileSync(join(slot, 'owner.json'), 'utf8')) as Owner
  } catch {
    return null
  }
}

function ageMs(path: string): number {
  try {
    return Date.now() - statSync(path).mtimeMs
  } catch {
    return 0
  }
}

/** Takes a free slot, or returns who holds them all. */
function tryAcquire(): { slot: string } | { busy: Owner[] } {
  mkdirSync(SLOT_DIR, { recursive: true })
  const busy: Owner[] = []
  for (let i = 0; i < SLOTS; i++) {
    const slot = join(SLOT_DIR, `slot-${i}`)
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        mkdirSync(slot)
        const owner: Owner = { pid: process.pid, cwd: ROOT, started: new Date().toISOString() }
        writeFileSync(join(slot, 'owner.json'), JSON.stringify(owner))
        return { slot }
      } catch (e) {
        if (code(e) !== 'EEXIST') throw e
      }
      const owner = readOwner(slot)
      const stale = owner ? !running(owner.pid) : ageMs(slot) > STARTING_MS
      // Look again right before removing, so a slot someone just took is left alone.
      if (!stale || readOwner(slot)?.pid !== owner?.pid) {
        if (owner) busy.push(owner)
        break
      }
      rmSync(slot, { recursive: true, force: true })
    }
  }
  return { busy }
}

async function acquire(): Promise<string> {
  let shown = ''
  for (;;) {
    const result = tryAcquire()
    if ('slot' in result) return result.slot
    const who = result.busy.map((o) => `PID ${o.pid} in ${o.cwd}`).join('; ') || 'a run starting'
    if (who !== shown) {
      console.error(`e2e: waiting for another e2e run to finish (${who})…`)
      shown = who
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
}

let slot: string | null = null
let group: number | undefined

function release() {
  if (slot) rmSync(slot, { recursive: true, force: true })
  slot = null
}

function stopGroup(signal: NodeJS.Signals) {
  if (group === undefined) return
  try {
    process.kill(-group, signal)
  } catch {
    // Already gone.
  }
}

process.on('exit', release)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    if (group === undefined) process.exit(128 + constants.signals[signal])
    // Playwright stops its browsers and servers; the exit handler below then releases the slot.
    stopGroup(signal)
  })
}

if (!process.env.CI) slot = await acquire()

const child = spawn(
  join(ROOT, 'node_modules', '.bin', 'playwright'),
  ['test', ...process.argv.slice(2)],
  {
    cwd: ROOT,
    stdio: 'inherit',
    detached: true,
  },
)
group = child.pid
child.on('error', (e) => {
  console.error(`e2e: could not start Playwright: ${e.message}`)
  process.exit(1)
})
child.on('exit', (exitCode, signal) => {
  // Anything Playwright left behind in its group (a server that ignored the shutdown).
  stopGroup('SIGTERM')
  group = undefined
  process.exit(exitCode ?? (signal ? 128 + constants.signals[signal] : 1))
})
