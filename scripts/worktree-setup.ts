/**
 * Prepares a fresh git worktree of this repository: `node scripts/worktree-setup.ts`
 *
 * node_modules comes from the main checkout as an APFS clone (`cp -c`, copy-on-write: about a
 * second and almost no disk) when the lockfiles match, otherwise from `npm ci`. It is never a
 * symlink: node_modules/.vite holds Vite's cache and process lock, which must stay per checkout.
 *
 * --force replaces an existing node_modules.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEV_PORT, PREVIEW_PORT } from '../e2e/ports.ts'

const HERE = dirname(dirname(fileURLToPath(import.meta.url)))
const git = (...args: string[]) => execFileSync('git', args, { cwd: HERE, encoding: 'utf8' }).trim()

const top = git('rev-parse', '--show-toplevel')
const main = dirname(resolve(git('rev-parse', '--path-format=absolute', '--git-common-dir')))
if (resolve(top) === main) {
  console.error('This is the main checkout; run it inside a worktree (git worktree add …).')
  process.exit(1)
}

const modules = join(top, 'node_modules')
const sameLock = (() => {
  try {
    const lock = (dir: string) => readFileSync(join(dir, 'package-lock.json'), 'utf8')
    return lock(top) === lock(main)
  } catch {
    return false
  }
})()

if (existsSync(modules) && !process.argv.includes('--force')) {
  console.log('node_modules is already there (--force replaces it).')
} else {
  rmSync(modules, { recursive: true, force: true })
  const run = (cmd: string, args: string[]) =>
    execFileSync(cmd, args, { cwd: top, stdio: 'inherit' })
  if (process.platform === 'darwin' && sameLock && existsSync(join(main, 'node_modules'))) {
    console.log(`Cloning node_modules from ${main}…`)
    run('cp', ['-cR', join(main, 'node_modules'), modules])
    // Caches of the main checkout: Vite's dep cache and lock, tsc build info.
    rmSync(join(modules, '.vite'), { recursive: true, force: true })
    rmSync(join(modules, '.tmp'), { recursive: true, force: true })
  } else {
    run('npm', ['ci'])
  }
}

console.log(`
Ready: ${top}
  npm run e2e          dev server ${DEV_PORT}, preview ${PREVIEW_PORT} (this checkout only)
  npm run e2e:quick    desktop project only; add spec names, e.g. npm run e2e:quick -- flow
  Review server: YT_FAKE=1 node cloud/main.ts on DEV_PORT + 1000 (see AGENTS.md).
  (4180 is the tablet's cloud/ server from the main checkout; do not start a second one on it.)
`)
