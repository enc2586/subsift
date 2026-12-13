/**
 * `npm run e2e`: Playwright, but only one run at a time on this machine (E2E_SLOTS, default 1).
 * When that place is taken, the run goes to another machine over SSH, if one is configured.
 *
 * Agents in several worktrees start e2e together. Each run starts a few browsers and two Vite
 * servers, and even two at once make this 16 GB Mac hard to use.
 *
 *   node scripts/e2e.ts [playwright test args]   e.g. npm run e2e -- flow --project=desktop
 *
 * A slot is a folder under ~/.cache/subsift/e2e-slots/ (E2E_SLOT_DIR). mkdir is atomic, so only one
 * process can take a slot; owner.json says who holds it. A slot whose owner is no longer running
 * (killed with SIGKILL, machine slept…) is taken back by the next run.
 *
 * The remote machine is an SSH destination in ~/.config/subsift/e2e-remote (kept out of the
 * repository), or E2E_REMOTE; E2E_REMOTE=off keeps every run here. It needs bash, nvm with Node 24
 * and the system libraries of Chromium (`npx playwright install-deps chromium`). It has
 * E2E_REMOTE_SLOTS slots (default 3), each with a work folder of its own, so runs there do not
 * overwrite each other's files. The files git sees here (uncommitted ones included, ignored ones
 * such as private/ never) are copied to ~/.cache/subsift-e2e/work (the first slot) or work-<n>
 * there; a failed run brings test-results/ and playwright-report/ back. If the machine is off or
 * cannot be set up, the run waits for this one. Machines that are off are not woken.
 *
 * Playwright runs in its own process group. When it ends, or this script gets Ctrl-C / SIGTERM,
 * only that group is stopped, so nobody needs `pkill -f` and other sessions' browsers stay alive.
 * On CI there is one job per machine, so the slot is skipped.
 *
 * Only the web servers the selected specs use are started (see servers()), so a run without
 * e2e/pwa.spec.ts skips the production build.
 */
import { execFileSync, spawn, type ChildProcess, type StdioOptions } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { constants, homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

type Owner = { pid: number; cwd: string; started: string }

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const SLOT_DIR = process.env.E2E_SLOT_DIR || join(homedir(), '.cache', 'subsift', 'e2e-slots')
const SLOTS = Math.max(1, Math.floor(Number(process.env.E2E_SLOTS)) || 1)
/** Runs at once on the remote machine (12 cores there; one run uses about 35% of them on average, in bursts). */
const REMOTE_SLOTS = Math.max(1, Math.floor(Number(process.env.E2E_REMOTE_SLOTS)) || 3)
const POLL_MS = 2000
/** A slot folder without owner.json is a run that is just starting, unless it is older than this. */
const STARTING_MS = 10_000
const REMOTE_PREFIX = 'remote-'
/** How long an unreachable remote machine is left alone before it is tried again. */
const REMOTE_RETRY_MS = 30_000
/** Relative to the remote home folder. The first slot keeps the folder (and node_modules) it always had. */
const REMOTE_BASE = '.cache/subsift-e2e'
const remoteDir = (n: number) => `${REMOTE_BASE}/${n === 0 ? 'work' : `work-${n}`}`
/** Where the run on the remote machine keeps its own slot, so two runs there do not queue behind each other. */
const remoteSlotDir = (n: number) => `${REMOTE_BASE}/slots-${n}`
const RESULTS = ['test-results', 'playwright-report']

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

/** Takes the first free slot of `names`, or returns who holds them all. */
function tryAcquire(names: string[]): { slot: string; name: string } | { busy: Owner[] } {
  mkdirSync(SLOT_DIR, { recursive: true })
  const busy: Owner[] = []
  for (const name of names) {
    const slot = join(SLOT_DIR, name)
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        mkdirSync(slot)
        const owner: Owner = { pid: process.pid, cwd: ROOT, started: new Date().toISOString() }
        writeFileSync(join(slot, 'owner.json'), JSON.stringify(owner))
        return { slot, name }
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

/** The SSH destination to hand runs to, or null when this run has to stay here. */
function remoteHost(args: string[]): string | null {
  // These need this machine's screen, servers or earlier results.
  const local = /^(--headed|--ui|--debug|--last-failed|--update-snapshots|-u$)/
  if (process.env.E2E_REUSE || process.env.E2E_PORT || args.some((a) => local.test(a))) return null
  let host = process.env.E2E_REMOTE
  if (host === undefined) {
    try {
      host = readFileSync(join(homedir(), '.config', 'subsift', 'e2e-remote'), 'utf8')
    } catch {
      return null
    }
  }
  host = host.trim()
  // A leading dash would be read by ssh as an option.
  return !host || host === 'off' || host === '0' || host.startsWith('-') ? null : host
}

let slot: string | null = null
let group: number | undefined
let interrupted: NodeJS.Signals | null = null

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
    interrupted = signal
    // SIGINT whatever we got: on it Playwright stops its browsers and its servers (which have their
    // own process groups), while SIGTERM leaves the servers running. The slot is released on exit.
    stopGroup('SIGINT')
  })
}

/** Starts a child in its own process group, which Ctrl-C and SIGTERM are passed on to. */
function start(command: string, args: string[], stdio: StdioOptions): ChildProcess {
  const child = spawn(command, args, { cwd: ROOT, stdio, detached: true })
  group = child.pid
  return child
}

/** Waits for `child`, then stops whatever it left behind in its group. */
function finished(child: ChildProcess): Promise<number> {
  return new Promise((resolve) => {
    const done = (status: number) => {
      stopGroup('SIGTERM')
      group = undefined
      // Ctrl-C or SIGTERM during a remote step must not go on to the next one.
      if (interrupted) process.exit(128 + constants.signals[interrupted])
      resolve(status)
    }
    child.on('error', (e) => {
      console.error(`e2e: could not start ${child.spawnfile}: ${e.message}`)
      done(1)
    })
    child.on('close', (exitCode, signal) =>
      done(exitCode ?? (signal ? 128 + constants.signals[signal] : 1)),
    )
  })
}

function ssh(host: string, script: string, stdio: StdioOptions): ChildProcess {
  const options = ['BatchMode=yes', 'ConnectTimeout=5', 'ServerAliveInterval=15']
  return start('ssh', [...options.flatMap((o) => ['-o', o]), host, script], stdio)
}

/** Runs `script` on `host`; `input` goes to its stdin and its stdout is returned. */
async function sshData(host: string, script: string, input?: Buffer) {
  const child = ssh(host, script, ['pipe', 'pipe', 'inherit'])
  const out: Buffer[] = []
  child.stdout?.on('data', (chunk: Buffer) => out.push(chunk))
  // A lost connection shows up in the exit code.
  child.stdin?.on('error', () => {})
  child.stdin?.end(input)
  const status = await finished(child)
  return { status, stdout: Buffer.concat(out) }
}

/** A tarball of what git sees in this checkout: tracked and untracked files, never ignored ones. */
function sources(): Buffer {
  const listed = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  const files = listed
    .split('\0')
    // Deleted files are still listed. private/ is ignored already; it must never leave this Mac.
    .filter((f) => f && !f.startsWith('private/') && existsSync(join(ROOT, f)))
  return execFileSync('tar', ['--no-xattrs', '--null', '-T', '-', '-czf', '-'], {
    cwd: ROOT,
    input: files.join('\0'),
    env: { ...process.env, COPYFILE_DISABLE: '1' },
    maxBuffer: 256 * 1024 * 1024,
  })
}

const REMOTE_NODE = '. ~/.nvm/nvm.sh >/dev/null && nvm use 24 >/dev/null'
const LAUNCH = `node -e "require('@playwright/test').chromium.launch().then((b) => b.close())"`
const prepare = (dir: string) => `set -e
mkdir -p ~/${dir} && cd ~/${dir}
find . -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
tar -xzf -
${REMOTE_NODE}
lock=$(sha256sum package-lock.json | cut -d' ' -f1)
if [ "$(cat node_modules/.lock-hash 2>/dev/null)" != "$lock" ]; then
  npm ci --no-audit --no-fund >&2
  echo "$lock" > node_modules/.lock-hash
fi
${LAUNCH} >/dev/null 2>&1 || { npx playwright install chromium >&2; ${LAUNCH} >&2; }
`

function quote(arg: string): string {
  return `'${arg.replaceAll("'", `'\\''`)}'`
}

/**
 * One run on `host`. 'unreachable' and 'failed' (could not be set up, or the connection dropped)
 * mean the tests did not finish there; a number is Playwright's own exit code.
 */
async function runRemote(
  host: string,
  n: number,
  args: string[],
): Promise<number | 'unreachable' | 'failed'> {
  const dir = remoteDir(n)
  if ((await sshData(host, 'true')).status !== 0) return 'unreachable'
  console.error(`e2e: this machine is busy, running on ${host}…`)
  if ((await sshData(host, prepare(dir), sources())).status !== 0) return 'failed'

  // ssh does not pass signals on, so the far side stops the run when our end of stdin closes.
  const run = `cd ~/${dir} && ${REMOTE_NODE} || exit 255
exec 3<&0
E2E_REMOTE=off E2E_SLOT_DIR=~/${remoteSlotDir(n)} node scripts/e2e.ts ${args.map(quote).join(' ')} &
pid=$!
(cat <&3; kill -TERM $pid) >/dev/null 2>&1 &
wait $pid`
  const status = await finished(ssh(host, run, ['pipe', 'inherit', 'inherit']))
  if (status === 255) return 'failed'

  for (const dir of RESULTS) rmSync(join(ROOT, dir), { recursive: true, force: true })
  if (status !== 0) {
    const names = RESULTS.join(' ')
    const pack = `cd ~/${dir} && tar -czf - $(ls -d ${names} 2>/dev/null)`
    const results = await sshData(host, pack)
    if (results.status === 0)
      execFileSync('tar', ['-xzf', '-'], { cwd: ROOT, input: results.stdout })
    console.error(`e2e: the run on ${host} failed; its ${names} are in this checkout.`)
  }
  return status
}

/**
 * Which of the two web servers the selected specs need (E2E_SERVERS for playwright.config.ts).
 * The preview server builds the app first, which is most of a short run; only pwa.spec.ts uses it.
 * Asks Playwright for the selected files, so filters, --project and --grep all count. When that
 * cannot be told, both start.
 */
function servers(bin: string, args: string[]): string {
  const both = 'dev,preview'
  if (args.some((a) => /^--(ui|list)/.test(a))) return both
  try {
    const out = execFileSync(bin, ['test', '--list', '--reporter=json', ...args], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    })
    const files = (JSON.parse(out) as { suites: { file: string }[] }).suites.map((s) => s.file)
    if (!files.length) return both
    const needed = []
    if (files.some((f) => !f.endsWith('pwa.spec.ts'))) needed.push('dev')
    if (files.some((f) => f.endsWith('pwa.spec.ts'))) needed.push('preview')
    return needed.join(',')
  } catch {
    return both
  }
}

async function runLocal(args: string[]): Promise<number> {
  const bin = join(ROOT, 'node_modules', '.bin', 'playwright')
  process.env.E2E_SERVERS ??= servers(bin, args)
  return finished(start(bin, ['test', ...args], 'inherit'))
}

async function main(args: string[]): Promise<number> {
  if (process.env.CI) return runLocal(args)
  let host = remoteHost(args)
  let retryAt = 0
  let shown = ''
  for (;;) {
    const local = Array.from({ length: SLOTS }, (_, i) => `slot-${i}`)
    const remote = Array.from({ length: REMOTE_SLOTS }, (_, i) => `${REMOTE_PREFIX}${i}`)
    const names = host && Date.now() >= retryAt ? [...local, ...remote] : local
    const result = tryAcquire(names)
    if ('busy' in result) {
      const who = result.busy.map((o) => `PID ${o.pid} in ${o.cwd}`).join('; ') || 'a run starting'
      if (who !== shown) {
        console.error(`e2e: waiting for another e2e run to finish (${who})…`)
        shown = who
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS))
      continue
    }
    slot = result.slot
    if (!result.name.startsWith(REMOTE_PREFIX) || !host) return runLocal(args)

    const status = await runRemote(host, Number(result.name.slice(REMOTE_PREFIX.length)), args)
    if (typeof status === 'number') return status
    release()
    if (status === 'unreachable') {
      retryAt = Date.now() + REMOTE_RETRY_MS
    } else {
      console.error(`e2e: could not run on ${host}; waiting for this machine instead.`)
      host = null
    }
  }
}

process.exit(await main(process.argv.slice(2)))
