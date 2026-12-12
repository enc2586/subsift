/**
 * Build identity. `__BUILD__` is compiled into the app (Settings shows it) and the same record is
 * written to dist/version.json, which the app fetches to find out whether the server holds a
 * different build than the one it is running.
 *
 * The id changes on every build, so a rebuild with uncommitted changes counts as new too.
 */
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin, ResolvedConfig } from 'vite'
import type { BuildInfo } from '../src/lib/app-update.ts'

function git(args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return null
  }
}

export function buildInfo(now = Date.now()): BuildInfo {
  const head = git(['rev-parse', '--short=7', 'HEAD'])
  // A "+" after the hash means the build includes changes that are not committed yet.
  const dirty = head !== null && !!git(['status', '--porcelain'])
  const commit = head ? head + (dirty ? '+' : '') : 'unknown'
  return { id: `${commit}-${now.toString(36)}`, commit, builtAt: now }
}

export function version(): Plugin {
  const info = buildInfo()
  let config: ResolvedConfig
  return {
    name: 'subsift:version',
    config: () => ({ define: { __BUILD__: JSON.stringify(info) } }),
    configResolved(c) {
      config = c
    },
    closeBundle() {
      if (config.command !== 'build') return
      writeFileSync(join(config.build.outDir, 'version.json'), JSON.stringify(info) + '\n')
    },
  }
}
