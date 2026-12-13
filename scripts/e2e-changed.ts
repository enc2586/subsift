/**
 * `npm run e2e:changed`: runs only the e2e specs that the changes of this branch can affect.
 *
 *   node scripts/e2e-changed.ts [playwright test args]   e.g. npm run e2e:changed -- --project=desktop
 *   node scripts/e2e-changed.ts --print                  only show which specs it would run
 *
 * Changed files are those since the merge base with main (E2E_BASE to compare with something else),
 * committed or not, plus untracked ones. Each file goes through RULES below; the first rule that
 * matches decides. A file no rule knows runs every spec, so a gap in the table costs time, not
 * coverage. The specs then go to scripts/e2e.ts, with its queue and remote machine.
 *
 * Playwright's own --only-changed follows imports from the spec files, and the specs reach the app
 * through the dev server, not imports, so it would miss every change under src/.
 *
 * When you add a spec or a feature folder, add its rule here.
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

/** Spec names (e2e/<name>.spec.ts), 'none' for no e2e at all, 'all' for every spec. */
type Target = string[] | 'none' | 'all'

/** The app's main paths and the check that nothing is cut off; most UI changes land here. */
const UI = ['flow', 'overflow']

const RULES: [RegExp, Target][] = [
  // A spec runs itself. Helpers shared by specs (plan.ts, ports.ts) fall through to 'all'.
  [/^e2e\/[\w-]+\.spec\.ts$/, []],
  [/^(docs\/|[^/]+\.md$|LICENSE|\.github\/|\.claude\/|\.githooks\/|\.vscode\/)/, 'none'],
  [/^(eslint\.config|\.prettier|\.editorconfig|\.gitignore|components\.json$)/, 'none'],
  [/^tests\/fixtures\//, 'all'],
  [/^tests\//, 'none'],
  // scripts/e2e*.ts run on every e2e run anyway; make-fixtures' output is tests/fixtures/.
  [/^scripts\//, 'none'],
  [/^(cloud\/|src\/lib\/cloud)/, ['hosted']],
  [/^(build\/pwa\.ts|public\/)/, ['pwa']],
  [/^(build\/version\.ts|src\/lib\/app-update\.ts)/, ['update', 'pwa']],
  [/^src\/lib\/(auth|youtube-oauth|unsub-queue)\.ts$|^src\/ui\/UnsubscribePanel/, ['unsubscribe']],
  [/^src\/lib\/(analysis|channel-info[\w.-]*)\.ts$/, ['hosted', ...UI]],
  [/^src\/lib\/fullscreen/, ['fullscreen', 'flow']],
  [/^src\/lib\/haptics/, ['haptics']],
  [/^src\/(lib\/onboarding\.ts|ui\/onboarding\/)/, ['onboarding', 'overflow']],
  // Copy changes move text in every screen and break specs that look for it.
  [/^src\/lib\/i18n/, ['i18n', 'onboarding', ...UI]],
  // Most specs reach the deck through the summary and the plan screen (e2e/plan.ts); flow.spec.ts
  // takes the same path, so a break there shows up in UI without running every spec.
  [
    /^src\/(lib\/(deck[\w.-]*|swipe|spring[\w.-]*)\.ts|ui\/(Deck|Card|CardDetail)\.svelte)$/,
    [...UI, 'haptics', 'fullscreen', 'unsubscribe', 'hosted'],
  ],
  [/^src\/ui\/Result\.svelte$/, [...UI, 'unsubscribe']],
  [/^src\/ui\/Settings\.svelte$/, [...UI, 'update', 'hosted', 'i18n']],
  // Shared by every screen: the CSP, styles, the shell and the state machine.
  [/^(build\/csp\.ts|src\/app\.css|src\/App\.svelte|src\/main\.ts|index\.html)$/, 'all'],
  [/^src\//, UI],
]

function git(args: string[]): string[] {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)
}

function changedFiles(): string[] {
  const base = process.env.E2E_BASE || git(['merge-base', 'HEAD', 'main'])[0]
  const files = [
    ...git(['diff', '--name-only', base]),
    ...git(['ls-files', '--others', '--exclude-standard']),
  ]
  return [...new Set(files)].sort()
}

function targetOf(file: string): Target {
  for (const [pattern, target] of RULES) {
    if (!pattern.test(file)) continue
    if (Array.isArray(target) && target.length === 0) {
      // The spec itself, unless it was deleted.
      return existsSync(join(ROOT, file)) ? [file.slice('e2e/'.length, -'.spec.ts'.length)] : 'none'
    }
    return target
  }
  return 'all'
}

const args = process.argv.slice(2)
const print = args.includes('--print')
const files = changedFiles()
const specs = new Set<string>()
const all: string[] = []
for (const file of files) {
  const target = targetOf(file)
  if (target === 'all') all.push(file)
  else if (target !== 'none') for (const spec of target) specs.add(spec)
}
// A rule that names a spec that is gone would quietly test less; run everything until it is fixed.
for (const spec of specs) {
  if (existsSync(join(ROOT, 'e2e', `${spec}.spec.ts`))) continue
  console.error(`e2e:changed: RULES name e2e/${spec}.spec.ts, which does not exist; fix the rule.`)
  all.push(`(rule for ${spec})`)
}

if (all.length) {
  const shown = all.slice(0, 5).join(', ') + (all.length > 5 ? ` and ${all.length - 5} more` : '')
  console.error(`e2e:changed: every spec, because of ${shown}`)
} else if (specs.size === 0) {
  console.error(`e2e:changed: ${files.length} changed files, none needs e2e.`)
  process.exit(0)
} else {
  console.error(`e2e:changed: ${[...specs].sort().join(', ')} (from ${files.length} changed files)`)
}

if (print) {
  for (const file of files) {
    const target = targetOf(file)
    console.log(`${file}\t${Array.isArray(target) ? target.join(' ') || '-' : target}`)
  }
  process.exit(0)
}

// e2e/<name>.spec.ts as the filter: a bare "flow" would also pick overflow.spec.ts.
const filters = all.length ? [] : [...specs].sort().map((s) => `e2e/${s}.spec.ts`)
const child = spawn(process.execPath, [join(ROOT, 'scripts', 'e2e.ts'), ...filters, ...args], {
  cwd: ROOT,
  stdio: 'inherit',
})
// Ctrl-C reaches both processes through the terminal; SIGTERM and SIGHUP only reach this one.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
  process.on(signal, () => child.kill(signal))
child.on('close', (status, signal) => process.exit(status ?? (signal ? 1 : 0)))
