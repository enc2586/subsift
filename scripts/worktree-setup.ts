/**
 * Prepares a fresh git worktree of this repository: `node scripts/worktree-setup.ts`
 *
 * node_modules comes from the main checkout as an APFS clone (`cp -c`, copy-on-write: about a
 * second and almost no disk) when the main checkout's installed `.package-lock.json` satisfies
 * this worktree's `package-lock.json`, otherwise from `npm ci`. It is never a symlink:
 * node_modules/.vite holds Vite's cache and process lock, which must stay per checkout.
 *
 * --force replaces an existing node_modules.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REVIEW_PORT } from './review-port.ts'

interface LockPackage {
  version?: string
  integrity?: string
  optional?: boolean
  link?: boolean
}

interface Lockfile {
  packages?: Record<string, LockPackage>
}

function parsePackages(json: string): Record<string, LockPackage> | null {
  try {
    const parsed = JSON.parse(json) as Lockfile | null
    if (!parsed || typeof parsed !== 'object') return null
    const { packages } = parsed
    if (!packages || typeof packages !== 'object' || Array.isArray(packages)) return null
    return packages
  } catch {
    return null
  }
}

function entryMatches(wanted: LockPackage, installed: LockPackage): boolean {
  if (wanted.version !== installed.version) return false
  if (wanted.integrity !== undefined && wanted.integrity !== installed.integrity) return false
  return true
}

/**
 * Checks whether an installed `node_modules/.package-lock.json` satisfies `package-lock.json`.
 * Required packages must exist with matching version and integrity; optional packages may be
 * absent (e.g. other platforms), but any installed entry present in `package-lock.json` must match.
 */
export function lockMatches(wantedLockJson: string, installedLockJson: string): boolean {
  const wanted = parsePackages(wantedLockJson)
  const installed = parsePackages(installedLockJson)
  if (!wanted || !installed) return false

  for (const [pkgPath, wantedEntry] of Object.entries(wanted)) {
    if (pkgPath === '') continue
    if (!wantedEntry || typeof wantedEntry !== 'object') return false
    if (wantedEntry.optional || wantedEntry.link) continue
    if (!Object.hasOwn(installed, pkgPath)) return false
    const installedEntry = installed[pkgPath]
    if (!installedEntry || typeof installedEntry !== 'object') return false
    if (!entryMatches(wantedEntry, installedEntry)) return false
  }

  for (const [pkgPath, installedEntry] of Object.entries(installed)) {
    if (pkgPath === '') continue
    if (!Object.hasOwn(wanted, pkgPath)) continue
    const wantedEntry = wanted[pkgPath]
    if (!wantedEntry || typeof wantedEntry !== 'object' || wantedEntry.link) continue
    if (!installedEntry || typeof installedEntry !== 'object') return false
    if (!entryMatches(wantedEntry, installedEntry)) return false
  }

  return true
}

function readFileSafe(path: string): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

const PER_CHECKOUT_CACHES = ['.vite', '.vite-temp', '.vitest-cache', '.tmp']

function setup(): void {
  const here = dirname(dirname(fileURLToPath(import.meta.url)))
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: here, encoding: 'utf8' }).trim()

  const top = git('rev-parse', '--show-toplevel')
  const main = dirname(resolve(git('rev-parse', '--path-format=absolute', '--git-common-dir')))
  if (resolve(top) === main) {
    console.error('This is the main checkout; run it inside a worktree (git worktree add …).')
    process.exit(1)
  }

  const modules = join(top, 'node_modules')
  const force = process.argv.includes('--force')
  const topLock = readFileSafe(join(top, 'package-lock.json'))
  const topInstalledLock = readFileSafe(join(modules, '.package-lock.json'))
  const upToDate =
    existsSync(modules) &&
    !force &&
    topLock !== null &&
    topInstalledLock !== null &&
    lockMatches(topLock, topInstalledLock)

  if (upToDate) {
    console.log('node_modules is already up to date (--force replaces it).')
  } else {
    if (existsSync(modules) && !force) {
      console.log('node_modules is out of sync with package-lock.json; refreshing…')
    }
    rmSync(modules, { recursive: true, force: true })
    const run = (cmd: string, args: string[]) =>
      execFileSync(cmd, args, { cwd: top, stdio: 'inherit' })
    const mainInstalledLock = readFileSafe(join(main, 'node_modules', '.package-lock.json'))
    const canClone =
      process.platform === 'darwin' &&
      existsSync(join(main, 'node_modules')) &&
      topLock !== null &&
      mainInstalledLock !== null &&
      lockMatches(topLock, mainInstalledLock)

    if (canClone) {
      console.log(`Cloning node_modules from ${main}…`)
      let cloned = false
      try {
        run('cp', ['-cR', join(main, 'node_modules'), modules])
        cloned = true
      } catch {
        console.log('APFS clone failed; falling back to npm ci…')
        rmSync(modules, { recursive: true, force: true })
        run('npm', ['ci'])
      }
      if (cloned) {
        // Caches of the main checkout: Vite dep cache & temp, Vitest cache, tsc build info.
        for (const cache of PER_CHECKOUT_CACHES) {
          rmSync(join(modules, cache), { recursive: true, force: true })
        }
      }
    } else {
      run('npm', ['ci'])
    }
  }

  // Ensure the repo pre-commit hook path is set (kept relative so orphan pr-assets-* worktrees work).
  let hooksPath = ''
  try {
    hooksPath = execFileSync('git', ['config', '--get', 'core.hooksPath'], {
      cwd: top,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    // unset
  }
  if (!hooksPath) {
    execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: top })
  }

  console.log(`
Ready: ${top}
  Review server: npm run build && YT_FAKE=1 PORT=${REVIEW_PORT} node cloud/main.ts (see AGENTS.md).
  (4180 is the tablet's cloud/ server from the main checkout; do not start a second one on it.)
`)
}

// import.meta.main is Node 24.2+; before that, compare the script path.
const isMain =
  import.meta.main ??
  (!!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
if (isMain) setup()
